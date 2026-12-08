import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import ExcelJS from 'exceljs';
import { initDb, db } from './db';
import { seedDefaultRules, listRules, learnRuleFromCorrection, DEFAULT_CATEGORIES } from './categorization';
import { handleUpload, commitDocument, getDocumentWithRows, getUploadDir, processDocument } from './services';
import { deleteStoredFile } from './storage';
import { runReconciliation } from './reconciliation';
import { logger } from './logger';
import { uid, round2 } from './utils';

const app = express();
const PORT = Number(process.env.PORT || 4000);
const ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

// Supports exact origins and * wildcards, e.g. https://my-app-*.vercel.app.
const ORIGIN_PATTERNS = ALLOWED_ORIGINS.filter((origin) => origin.includes('*')).map((origin) => {
  const escaped = origin.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
});

function isAllowedOrigin(origin: string) {
  return ALLOWED_ORIGINS.includes(origin) || ORIGIN_PATTERNS.some((pattern) => pattern.test(origin));
}

app.use(cors({
  origin(origin, callback) {
    // Allow requests without an Origin header (curl, health checks, server-to-server).
    if (!origin || isAllowedOrigin(origin)) return callback(null, true);
    logger.warn('cors origin blocked', { origin, allowed: ALLOWED_ORIGINS });
    return callback(null, false);
  },
  credentials: true,
}));
app.use(express.json({ limit: '2mb' }));

// HTTP request log: method, path, status and duration for every request.
app.use((req, res, next) => {
  const startedAt = Date.now();
  res.on('finish', () => {
    logger.info('http', {
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      duration_ms: Date.now() - startedAt,
      ip: req.ip,
    });
  });
  next();
});

const uploadDir = getUploadDir();
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  dest: path.join(uploadDir, 'tmp'),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req: any, file: any, cb: any) => {
    const ok = ['.csv', '.xlsx', '.xls', '.pdf'].includes(path.extname(file.originalname).toLowerCase());
    if (ok) cb(null, true);
    else cb(new Error('Only CSV, XLS/XLSX, and PDF files are supported'));
  },
});

async function start() {
  await initDb();
  await seedDefaultRules();
  app.listen(PORT, () => {
    logger.info(`SmartSpend backend running on http://localhost:${PORT}`);
  });
}

// --- Health
app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'smartspend-backend' }));

// --- Documents
app.get('/api/documents', async (_req, res) => {
  const docs = await db.prepare(`SELECT d.*,
    (SELECT COUNT(*) FROM transactions t WHERE t.document_id=d.id) as transaction_count,
    (SELECT COUNT(*) FROM transactions t WHERE t.document_id=d.id AND t.review_status='pending') as pending_count,
    (SELECT COUNT(*) FROM raw_extractions r WHERE r.document_id=d.id AND jsonb_array_length(r.parse_warnings) > 0) as warnings_count
    FROM documents d ORDER BY d.created_at DESC`).all();
  res.json(docs);
});

app.get('/api/documents/:id', async (req, res) => {
  const doc = await getDocumentWithRows(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Not found' });
  res.json(doc);
});

app.get('/api/documents/:id/preview', async (req, res) => {
  const doc = await db.prepare('SELECT * FROM documents WHERE id=?').get(req.params.id) as any;
  if (!doc) return res.status(404).json({ error: 'Not found' });
  const [txRows, rawRows] = await Promise.all([
    db.prepare(`SELECT t.*, r.row_index, r.page_or_sheet, r.raw_payload, r.parse_warnings
      FROM transactions t LEFT JOIN raw_extractions r ON r.id=t.raw_extraction_id
      WHERE t.document_id=? ORDER BY r.row_index ASC`).all(req.params.id),
    db.prepare(`SELECT id, row_index, page_or_sheet, raw_payload, original_date_text, original_amount_text, description, reference_number, parse_warnings
      FROM raw_extractions WHERE document_id=? ORDER BY row_index ASC`).all(req.params.id),
  ]);
  const parseJson = <T>(val: any, fallback: T): T =>
    val ? (typeof val === 'string' ? JSON.parse(val) : val) : fallback;
  const transactions = (txRows as any[]).map((r: any) => ({
    ...r,
    raw_payload: parseJson(r.raw_payload, null),
    parse_warnings: parseJson(r.parse_warnings, []),
  }));
  const rawExtractions = (rawRows as any[]).map((r: any) => ({
    ...r,
    raw_payload: parseJson(r.raw_payload, null),
    parse_warnings: parseJson(r.parse_warnings, []),
  }));
  res.json({ document: doc, rawCount: rawExtractions.length, transactions, rawExtractions });
});

app.post('/api/documents/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const result = await handleUpload(req.file, req.body.doc_type, req.body.account_name);
    logger.info('document upload complete', {
      id: result.document?.id,
      original_name: result.document?.original_name,
      provider: result.document?.storage_provider,
      duplicate: result.duplicateUpload,
      parsed_rows: (result as any).parsedRows,
    });
    res.json(result);
  } catch (e: any) {
    logger.error(`document upload failed: ${req.file?.originalname || 'unknown file'}`, e);
    res.status(500).json({ error: e.message || 'Upload failed' });
  }
});

app.post('/api/documents/:id/reprocess', async (req, res) => {
  try {
    const doc = await db.prepare('SELECT * FROM documents WHERE id=?').get(req.params.id) as any;
    if (!doc) return res.status(404).json({ error: 'Not found' });
    // clear previous extractions/tx for clean reprocess (idempotent rebuild)
    await db.prepare('DELETE FROM reconciliation_matches WHERE transaction_id_a IN (SELECT id FROM transactions WHERE document_id=?) OR transaction_id_b IN (SELECT id FROM transactions WHERE document_id=?)').run(req.params.id, req.params.id);
    await db.prepare('DELETE FROM transactions WHERE document_id=?').run(req.params.id);
    await db.prepare('DELETE FROM raw_extractions WHERE document_id=?').run(req.params.id);
    const result = await processDocument(req.params.id);
    const fresh = await db.prepare('SELECT * FROM documents WHERE id=?').get(req.params.id);
    logger.info('document reprocessed', { id: req.params.id, parsed_rows: result.parsedRows });
    res.json({ document: fresh, ...result });
  } catch (e: any) {
    logger.error(`document reprocess failed: ${req.params.id}`, e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/documents/:id/commit', async (req, res) => {
  try {
    const result = await commitDocument(req.params.id);
    logger.info('document committed', { id: req.params.id, ...result });
    res.json(result);
  } catch (e: any) {
    logger.error(`document commit failed: ${req.params.id}`, e);
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/documents/commit', async (req, res) => {
  const ids: string[] = Array.isArray(req.body?.ids)
    ? req.body.ids.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
    : [];
  if (ids.length === 0) return res.status(400).json({ error: 'ids[] required' });
  const committed: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];
  for (const id of ids) {
    try {
      await commitDocument(id);
      committed.push(id);
    } catch (e: any) {
      failed.push({ id, error: e.message || 'Commit failed' });
    }
  }
  logger.info('bulk document commit', { requested: ids.length, committed: committed.length, failed: failed.length });
  res.json({ ok: true, committed: committed.length, ids: committed, failed });
});

app.delete('/api/documents/:id', async (req, res) => {
  const doc = await db.prepare('SELECT * FROM documents WHERE id=?').get(req.params.id) as any;
  if (!doc) return res.status(404).json({ error: 'Not found' });
  await db.transaction(async (tx) => {
    await tx.prepare('DELETE FROM reconciliation_matches WHERE transaction_id_a IN (SELECT id FROM transactions WHERE document_id=?) OR transaction_id_b IN (SELECT id FROM transactions WHERE document_id=?)').run(req.params.id, req.params.id);
    await tx.prepare('DELETE FROM transactions WHERE document_id=?').run(req.params.id);
    await tx.prepare('DELETE FROM raw_extractions WHERE document_id=?').run(req.params.id);
    await tx.prepare('DELETE FROM documents WHERE id=?').run(req.params.id);
  });
  try {
    await deleteStoredFile(doc);
  } catch (e: any) {
    logger.error(`failed to delete stored file for document ${req.params.id}`, e);
  }
  logger.info('document deleted', { id: req.params.id, original_name: doc.original_name, provider: doc.storage_provider });
  res.json({ ok: true });
});

function buildTransactionFilters(query: Record<string, any>) {
  const { q, category, account, type, review_status, date_from, date_to, doc_id, excluded } = query;
  const where: string[] = [];
  const params: any[] = [];
  if (q) {
    where.push(`(t.description ILIKE ? OR t.merchant_normalized ILIKE ? OR t.reference_number ILIKE ?)`);
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (category) { where.push(`t.category = ?`); params.push(category); }
  if (account) { where.push(`t.account_name_masked = ?`); params.push(account); }
  if (type) { where.push(`t.transaction_type = ?`); params.push(type); }
  if (review_status) { where.push(`t.review_status = ?`); params.push(review_status); }
  if (date_from) { where.push(`t.transaction_date >= ?`); params.push(date_from); }
  if (date_to) { where.push(`t.transaction_date <= ?`); params.push(date_to); }
  if (doc_id) { where.push(`t.document_id = ?`); params.push(doc_id); }
  if (excluded === 'true') where.push(`t.is_excluded_from_spend = true`);
  if (excluded === 'false') where.push(`t.is_excluded_from_spend = false`);
  return { whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

// --- Transactions
app.get('/api/transactions', async (req, res) => {
  const { whereSql, params } = buildTransactionFilters(req.query as any);
  const limit = Math.min(Math.max(1, Number((req.query as any).limit) || 200), 1000);
  const offset = Math.max(0, Number((req.query as any).offset) || 0);
  const [countRow, rows] = await Promise.all([
    db.prepare(`SELECT COUNT(*) as c FROM transactions t ${whereSql}`).get(...params),
    db.prepare(`
      SELECT t.*, d.original_name as source_document_name, d.doc_type
      FROM transactions t JOIN documents d ON d.id=t.document_id
      ${whereSql}
      ORDER BY t.transaction_date DESC, t.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset),
  ]);
  res.json({ total: Number((countRow as any)?.c || 0), limit, offset, transactions: rows });
});

app.get('/api/transactions/export', async (req, res) => {
  const { whereSql, params } = buildTransactionFilters(req.query as any);
  const rows = await db.prepare(`
    SELECT t.transaction_date, t.original_date_text, t.description, t.merchant_normalized, t.amount, t.currency, t.transaction_type,
           t.category, t.payment_method, t.account_name_masked, t.reference_number, t.source_row_ref, t.review_status,
           t.is_excluded_from_spend, t.exclude_reason, t.confidence_score, d.original_name as source_document
    FROM transactions t JOIN documents d ON d.id=t.document_id
    ${whereSql} ORDER BY t.transaction_date DESC
  `).all(...params) as any[];

  const header = ['transaction_date','original_date_text','description','merchant_normalized','amount','currency','transaction_type','category','payment_method','account_name_masked','reference_number','source_row_ref','review_status','is_excluded_from_spend','exclude_reason','confidence_score','source_document'];
  if (String((req.query as any).format || '').toLowerCase() === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'SmartSpend';
    const sheet = workbook.addWorksheet('Transactions', { views: [{ state: 'frozen', ySplit: 1 }] });
    const widths: Record<string, number> = {
      transaction_date: 15, original_date_text: 16, description: 48, merchant_normalized: 24, amount: 14,
      currency: 9, transaction_type: 14, category: 22, payment_method: 17, account_name_masked: 24,
      reference_number: 20, source_row_ref: 22, review_status: 14, is_excluded_from_spend: 18,
      exclude_reason: 40, confidence_score: 13, source_document: 30,
    };
    sheet.columns = header.map((key) => ({ header: key, key, width: widths[key] || 18 }));
    sheet.addRows(rows);
    sheet.getRow(1).font = { bold: true };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9F3EF' } };
    sheet.autoFilter = { from: 'A1', to: `${String.fromCharCode(64 + header.length)}1` };
    sheet.getColumn('amount').numFmt = '#,##0.00';
    sheet.getColumn('confidence_score').numFmt = '0%';
    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="smartspend-transactions.xlsx"');
    res.send(Buffer.from(buffer as ArrayBuffer));
    return;
  }
  const esc = (v: any) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header.join(','), ...rows.map(r => header.map(h => esc(r[h])).join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="smartspend-transactions.csv"');
  res.send(csv);
});

app.patch('/api/transactions/:id', async (req, res) => {
  const t = await db.prepare('SELECT * FROM transactions WHERE id=?').get(req.params.id) as any;
  if (!t) return res.status(404).json({ error: 'Not found' });
  const { category, description, merchant_normalized, transaction_type, review_status, is_excluded_from_spend, notes, transaction_date, amount } = req.body || {};
  const parsedAmount = amount !== undefined ? Number(amount) : t.amount;
  if (!Number.isFinite(parsedAmount)) return res.status(400).json({ error: 'Invalid amount' });
  const next = {
    category: category ?? t.category,
    description: description ?? t.description,
    merchant_normalized: merchant_normalized ?? t.merchant_normalized,
    transaction_type: transaction_type ?? t.transaction_type,
    review_status: review_status ?? t.review_status,
    is_excluded_from_spend: is_excluded_from_spend !== undefined ? Boolean(is_excluded_from_spend) : t.is_excluded_from_spend,
    notes: notes ?? t.notes,
    transaction_date: transaction_date ?? t.transaction_date,
    amount: parsedAmount,
  };
  await db.prepare(`UPDATE transactions SET category=@category, description=@description, merchant_normalized=@merchant_normalized,
    transaction_type=@transaction_type, review_status=@review_status, is_excluded_from_spend=@is_excluded_from_spend, notes=@notes,
    transaction_date=@transaction_date, amount=@amount, updated_at=NOW() WHERE id=@id`)
    .run({ ...next, id: req.params.id });
  const updated = await db.prepare('SELECT * FROM transactions WHERE id=?').get(req.params.id);
  res.json(updated);
});

app.post('/api/transactions/bulk-categorize', async (req, res) => {
  const { ids, category, learn_rule } = req.body || {};
  if (!Array.isArray(ids) || ids.length === 0 || !category) return res.status(400).json({ error: 'ids[] and category required' });
  await db.transaction(async (tx) => {
    const stmt = tx.prepare(`UPDATE transactions SET category=?, review_status='approved', updated_at=NOW() WHERE id=?`);
    for (const id of ids) await stmt.run(category, id);
  });
  let ruleId: string | null = null;
  if (learn_rule && ids.length > 0) {
    const first = await db.prepare('SELECT description FROM transactions WHERE id=?').get(ids[0]) as any;
    if (first) ruleId = await learnRuleFromCorrection(first.description, category);
  }
  res.json({ ok: true, updated: ids.length, ruleId });
});

app.post('/api/transactions/:id/correct-category', async (req, res) => {
  const { category, learn_rule } = req.body || {};
  const t = await db.prepare('SELECT * FROM transactions WHERE id=?').get(req.params.id) as any;
  if (!t) return res.status(404).json({ error: 'Not found' });
  if (!category) return res.status(400).json({ error: 'category required' });
  await db.prepare(`UPDATE transactions SET category=?, review_status='approved', confidence_score=1.0, updated_at=NOW() WHERE id=?`).run(category, req.params.id);
  let ruleId: string | null = null;
  if (learn_rule) ruleId = await learnRuleFromCorrection(t.description, category);
  const updated = await db.prepare('SELECT * FROM transactions WHERE id=?').get(req.params.id);
  res.json({ transaction: updated, ruleId });
});

// --- Review / reconciliation
app.get('/api/review', async (_req, res) => {
  const [pendingTx, matches, counts] = await Promise.all([
    db.prepare(`SELECT t.*, d.original_name as source_document_name, d.doc_type
      FROM transactions t JOIN documents d ON d.id=t.document_id
      WHERE t.review_status='pending'
      ORDER BY COALESCE(t.confidence_score, 0) ASC, t.created_at DESC`).all(),
    db.prepare(`SELECT m.*,
        a.description as a_description, a.amount as a_amount, a.transaction_date as a_date, a.source_row_ref as a_source,
        a.category as a_category, a.account_name_masked as a_account, a.payment_method as a_payment_method,
        da.original_name as a_doc, da.doc_type as a_doc_type,
        b.description as b_description, b.amount as b_amount, b.transaction_date as b_date, b.source_row_ref as b_source,
        b.category as b_category, b.account_name_masked as b_account, b.payment_method as b_payment_method,
        db.original_name as b_doc, db.doc_type as b_doc_type
      FROM reconciliation_matches m
      JOIN transactions a ON a.id=m.transaction_id_a
      JOIN transactions b ON b.id=m.transaction_id_b
      JOIN documents da ON da.id=a.document_id
      JOIN documents db ON db.id=b.document_id
      WHERE m.status='suggested'
      ORDER BY m.score DESC, m.created_at DESC`).all(),
    db.prepare(`SELECT
        COUNT(*)::int as total,
        COUNT(*) FILTER (WHERE match_type = 'duplicate')::int as duplicates
      FROM reconciliation_matches WHERE status='suggested'`).get(),
  ]);
  const total = Number((counts as any)?.total || 0);
  const duplicates = Number((counts as any)?.duplicates || 0);
  res.json({
    pendingTransactions: pendingTx,
    suggestedMatches: matches,
    counts: {
      lowConfidence: (pendingTx as any[]).length,
      possibleMatches: total - duplicates,
      duplicates,
    },
  });
});

async function acceptReconciliationMatch(tx: any, match: any) {
  await tx.prepare(`UPDATE reconciliation_matches SET status='accepted' WHERE id=?`).run(match.id);

  if (match.match_type === 'duplicate') {
    // keep A, exclude B from spend but preserve record
    await tx.prepare(`UPDATE transactions SET linked_transaction_id=? WHERE id=? AND (linked_transaction_id IS NULL OR linked_transaction_id='')`).run(match.transaction_id_b, match.transaction_id_a);
    await tx.prepare(`UPDATE transactions SET is_excluded_from_spend = true, exclude_reason='Excluded: confirmed duplicate of another transaction', review_status='approved', linked_transaction_id=?, updated_at=NOW() WHERE id=?`).run(match.transaction_id_a, match.transaction_id_b);
    await tx.prepare(`UPDATE transactions SET review_status='approved', updated_at=NOW() WHERE id=?`).run(match.transaction_id_a);
  } else if (match.match_type === 'cc_bill_payment' || match.match_type === 'internal_transfer') {
    const reason = match.match_type === 'cc_bill_payment'
      ? 'Excluded from spend: confirmed credit card bill payment / settlement (card purchases counted separately)'
      : 'Excluded from spend: confirmed internal transfer';
    await tx.prepare(`UPDATE transactions SET is_excluded_from_spend = true, exclude_reason=?, transaction_type='transfer', review_status='approved', linked_transaction_id=?, updated_at=NOW() WHERE id=?`).run(reason, match.transaction_id_b, match.transaction_id_a);
    await tx.prepare(`UPDATE transactions SET is_excluded_from_spend = true, exclude_reason=?, transaction_type='transfer', review_status='approved', linked_transaction_id=?, updated_at=NOW() WHERE id=?`).run(reason, match.transaction_id_a, match.transaction_id_b);
  } else if (match.match_type === 'refund') {
    const [a, b] = await Promise.all([
      tx.prepare('SELECT * FROM transactions WHERE id=?').get(match.transaction_id_a),
      tx.prepare('SELECT * FROM transactions WHERE id=?').get(match.transaction_id_b),
    ]) as any[];
    // The positive side is the refund; the negative side is the original purchase.
    const refund = (a.amount > 0 ? a : b.amount > 0 ? b : null);
    const purchase = (refund?.id === a.id ? b : a);
    if (refund) {
      await tx.prepare(`UPDATE transactions SET transaction_type='refund', category='Refunds', review_status='approved', linked_transaction_id=?, updated_at=NOW() WHERE id=?`).run(purchase.id, refund.id);
    }
    await tx.prepare(`UPDATE transactions SET review_status='approved', linked_transaction_id=?, updated_at=NOW() WHERE id=?`).run(refund?.id || null, purchase.id);
  }
}

async function rejectReconciliationMatch(tx: any, match: any) {
  await tx.prepare(`UPDATE reconciliation_matches SET status='rejected' WHERE id=?`).run(match.id);
  if (match.match_type === 'cc_bill_payment' || match.match_type === 'internal_transfer') {
    // Rejecting the link means the user does not consider these a transfer pair.
    // Put both rows back in the queue instead of silently excluding real spend.
    await tx.prepare(`UPDATE transactions SET is_excluded_from_spend=false, exclude_reason=NULL,
      linked_transaction_id=NULL, updated_at=NOW() WHERE id IN (?, ?)`).run(match.transaction_id_a, match.transaction_id_b);
  } else if (match.match_type === 'refund') {
    await tx.prepare(`UPDATE transactions SET linked_transaction_id=NULL, updated_at=NOW() WHERE id IN (?, ?)`).run(match.transaction_id_a, match.transaction_id_b);
  }
}

function requestedIds(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0))]
    : [];
}

app.post('/api/review/transactions/bulk', async (req, res) => {
  const status = req.body?.status;
  if (status !== 'approved' && status !== 'rejected') {
    return res.status(400).json({ error: 'status must be approved or rejected' });
  }
  const result = status === 'approved'
    ? await db.prepare(`UPDATE transactions AS t SET review_status='approved', updated_at=NOW()
        WHERE t.review_status='pending' AND t.category IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM reconciliation_matches m
            WHERE m.status='suggested' AND m.match_type='duplicate'
              AND (m.transaction_id_a=t.id OR m.transaction_id_b=t.id)
          )`).run()
    : await db.prepare(`UPDATE transactions SET review_status='rejected', updated_at=NOW() WHERE review_status='pending'`).run();
  res.json({ ok: true, updated: result.changes });
});

app.post('/api/reconciliation/bulk-accept', async (req, res) => {
  const ids = requestedIds(req.body?.ids);
  if (ids.length === 0) return res.status(400).json({ error: 'ids[] required' });
  if (ids.length > 500) return res.status(400).json({ error: 'Bulk action is limited to 500 matches' });
  let accepted = 0;
  await db.transaction(async (tx) => {
    for (const id of ids) {
      const match = await tx.prepare(`SELECT * FROM reconciliation_matches WHERE id=? AND status='suggested'`).get(id) as any;
      if (!match) continue;
      await acceptReconciliationMatch(tx, match);
      accepted++;
    }
  });
  res.json({ ok: true, accepted });
});

app.post('/api/reconciliation/bulk-reject', async (req, res) => {
  const ids = requestedIds(req.body?.ids);
  if (ids.length === 0) return res.status(400).json({ error: 'ids[] required' });
  if (ids.length > 500) return res.status(400).json({ error: 'Bulk action is limited to 500 matches' });
  let rejected = 0;
  await db.transaction(async (tx) => {
    for (const id of ids) {
      const match = await tx.prepare(`SELECT * FROM reconciliation_matches WHERE id=? AND status='suggested'`).get(id) as any;
      if (!match) continue;
      await rejectReconciliationMatch(tx, match);
      rejected++;
    }
  });
  res.json({ ok: true, rejected });
});

app.post('/api/reconciliation/:id/accept', async (req, res) => {
  const match = await db.prepare('SELECT * FROM reconciliation_matches WHERE id=?').get(req.params.id) as any;
  if (!match) return res.status(404).json({ error: 'Not found' });
  await db.transaction(async (tx) => acceptReconciliationMatch(tx, match));
  res.json({ ok: true });
});

app.post('/api/reconciliation/:id/reject', async (req, res) => {
  const match = await db.prepare('SELECT * FROM reconciliation_matches WHERE id=?').get(req.params.id) as any;
  if (!match) return res.status(404).json({ error: 'Not found' });
  await db.transaction(async (tx) => rejectReconciliationMatch(tx, match));
  res.json({ ok: true });
});

app.post('/api/reconciliation/:id/keep-income', async (req, res) => {
  const m = await db.prepare('SELECT * FROM reconciliation_matches WHERE id=?').get(req.params.id) as any;
  if (!m) return res.status(404).json({ error: 'Not found' });
  if (m.match_type !== 'refund') return res.status(400).json({ error: 'Only refund matches can be kept as income' });
  await db.transaction(async (tx) => {
    await tx.prepare(`UPDATE reconciliation_matches SET status='rejected' WHERE id=?`).run(req.params.id);
    const rows = await Promise.all([
      tx.prepare('SELECT * FROM transactions WHERE id=?').get(m.transaction_id_a),
      tx.prepare('SELECT * FROM transactions WHERE id=?').get(m.transaction_id_b),
    ]) as any[];
    const credit = rows.find((r) => r && r.amount > 0);
    if (credit) {
      await tx.prepare(`UPDATE transactions SET transaction_type='credit', category='Income', review_status='approved',
        is_excluded_from_spend=false, exclude_reason=NULL, linked_transaction_id=NULL, updated_at=NOW() WHERE id=?`).run(credit.id);
    }
  });
  res.json({ ok: true });
});

app.post('/api/reconciliation/run', async (_req, res) => {
  const result = await runReconciliation();
  res.json(result);
});

// --- Rules
app.get('/api/rules', async (_req, res) => res.json(await listRules()));
app.post('/api/rules', async (req, res) => {
  const { pattern, match_field = 'any', category, priority = 100 } = req.body || {};
  if (!pattern || !category) return res.status(400).json({ error: 'pattern and category required' });
  try { new RegExp(pattern, 'i'); } catch { return res.status(400).json({ error: 'Invalid regular expression pattern' }); }
  const id = uid();
  await db.prepare(`INSERT INTO category_rules (id, pattern, match_field, category, priority, enabled, created_from_correction, created_at)
    VALUES (?, ?, ?, ?, ?, true, false, NOW())`).run(id, pattern, match_field, category, Number(priority));
  res.json(await db.prepare('SELECT * FROM category_rules WHERE id=?').get(id));
});
app.patch('/api/rules/:id', async (req, res) => {
  const r = await db.prepare('SELECT * FROM category_rules WHERE id=?').get(req.params.id) as any;
  if (!r) return res.status(404).json({ error: 'Not found' });
  const { pattern = r.pattern, match_field = r.match_field, category = r.category, priority = r.priority, enabled = r.enabled } = req.body || {};
  try { new RegExp(pattern, 'i'); } catch { return res.status(400).json({ error: 'Invalid regular expression pattern' }); }
  await db.prepare(`UPDATE category_rules SET pattern=?, match_field=?, category=?, priority=?, enabled=? WHERE id=?`).run(pattern, match_field, category, Number(priority), Boolean(enabled), req.params.id);
  res.json(await db.prepare('SELECT * FROM category_rules WHERE id=?').get(req.params.id));
});
app.delete('/api/rules/:id', async (req, res) => {
  await db.prepare('DELETE FROM category_rules WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// --- Analytics
app.get('/api/analytics/summary', async (req, res) => {
  const { date_from, date_to, account, payment_method, category } = req.query as any;
  const filters: string[] = [`t.review_status = 'approved'`, `t.is_excluded_from_spend = false`];
  const params: any[] = [];
  if (date_from) { filters.push(`t.transaction_date >= ?`); params.push(date_from); }
  if (date_to) { filters.push(`t.transaction_date <= ?`); params.push(date_to); }
  if (account) { filters.push(`t.account_name_masked = ?`); params.push(account); }
  if (payment_method) { filters.push(`t.payment_method = ?`); params.push(payment_method); }
  if (category) { filters.push(`t.category = ?`); params.push(category); }
  const where = `WHERE ${filters.join(' AND ')}`;

  const [totalsRow, pendingRow, byCategory, byMonth, byAccount, byMerchant, accountRows, methodRows] = await Promise.all([
    db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN amount > 0 AND transaction_type NOT IN ('refund') THEN amount ELSE 0 END),0) as total_income,
        COALESCE(SUM(CASE WHEN amount < 0 AND transaction_type != 'transfer' THEN ABS(amount) ELSE 0 END),0) as total_expenses,
        COALESCE(SUM(CASE WHEN transaction_type = 'refund' OR (amount > 0 AND transaction_type='refund') THEN amount ELSE 0 END),0) as total_refunds,
        COUNT(*) as transaction_count
      FROM transactions t ${where}
    `).get(...params),
    db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(ABS(amount)),0) as value FROM transactions t WHERE t.review_status='pending'`).get(),
    db.prepare(`
      SELECT COALESCE(category, 'Uncategorized') as category,
        COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END),0) as spent,
        COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END),0) as inflow,
        COUNT(*) as count
      FROM transactions t ${where}
      GROUP BY COALESCE(category, 'Uncategorized')
      ORDER BY spent DESC
    `).all(...params),
    db.prepare(`
      SELECT to_char(transaction_date, 'YYYY-MM') as month,
        COALESCE(SUM(CASE WHEN amount < 0 AND transaction_type != 'transfer' THEN ABS(amount) ELSE 0 END),0) as expenses,
        COALESCE(SUM(CASE WHEN amount > 0 AND transaction_type NOT IN ('refund') THEN amount ELSE 0 END),0) as income,
        COUNT(*) as count
      FROM transactions t ${where} AND transaction_date IS NOT NULL
      GROUP BY to_char(transaction_date, 'YYYY-MM')
      ORDER BY month ASC
    `).all(...params),
    db.prepare(`
      SELECT COALESCE(account_name_masked, 'Unknown') as account, COALESCE(payment_method,'unknown') as payment_method,
        COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END),0) as spent,
        COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END),0) as inflow,
        COUNT(*) as count
      FROM transactions t ${where}
      GROUP BY COALESCE(account_name_masked,'Unknown'), COALESCE(payment_method,'unknown')
      ORDER BY spent DESC
    `).all(...params),
    db.prepare(`
      SELECT COALESCE(merchant_normalized, description) as merchant,
        COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END),0) as spent,
        COUNT(*) as count
      FROM transactions t ${where} AND amount < 0
      GROUP BY COALESCE(merchant_normalized, description)
      ORDER BY spent DESC LIMIT 10
    `).all(...params),
    db.prepare(`SELECT DISTINCT account_name_masked FROM transactions WHERE account_name_masked IS NOT NULL ORDER BY account_name_masked`).all(),
    db.prepare(`SELECT DISTINCT payment_method FROM transactions WHERE payment_method IS NOT NULL ORDER BY payment_method`).all(),
  ]);

  const totals = totalsRow as any;
  const pending = pendingRow as any;
  const net = round2((totals.total_income || 0) - (totals.total_expenses || 0));
  const accounts = (accountRows as any[]).map((r: any) => r.account_name_masked);
  const paymentMethods = (methodRows as any[]).map((r: any) => r.payment_method);

  res.json({
    totals: { ...totals, net, total_income: round2(totals.total_income), total_expenses: round2(totals.total_expenses) },
    pending: { count: pending.count, value: round2(pending.value) },
    byCategory,
    byMonth,
    byAccount,
    byMerchant,
    filters: { accounts, paymentMethods, categories: DEFAULT_CATEGORIES },
    rules: {
      income: 'Sum of approved, non-excluded transactions with amount > 0 (excluding refunds).',
      expenses: 'Sum of absolute values of approved, non-excluded transactions with amount < 0 and type != transfer.',
      excluded: 'Transactions marked excluded from spend (internal transfers, CC bill payments matched to card purchases, confirmed duplicates) are preserved but not counted in totals.',
      scope: 'Only approved transactions are counted in dashboard totals. Pending/rejected are shown separately.'
    }
  });
});

app.get('/api/categories', (_req, res) => res.json(DEFAULT_CATEGORIES));

// global error handler
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error(`unhandled request error: ${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

start().catch((e) => {
  logger.error('failed to start server', e);
  process.exit(1);
});
