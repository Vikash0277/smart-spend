import fs from 'fs';
import { db } from './db';
import { uid, sha256 } from './utils';
import { parseDocument } from './parsers';
import { normalizeAndStore } from './normalize';
import { runReconciliation } from './reconciliation';
import { DocumentRecord } from './types';
import { deleteStoredFile, getUploadDir, materializeDocument, saveUploadedFile } from './storage';
import { logger } from './logger';

export { getUploadDir } from './storage';

export async function handleUpload(file: Express.Multer.File, docTypeInput?: string, accountNameInput?: string) {
  const buf = fs.readFileSync(file.path);
  const hash = sha256(buf);

  // idempotent: same file hash => return existing
  const existing = await db.prepare('SELECT * FROM documents WHERE sha256 = ?').get(hash) as DocumentRecord | undefined;
  if (existing) {
    try { fs.unlinkSync(file.path); } catch {}
    logger.info('duplicate document upload skipped', { id: existing.id, original_name: file.originalname, sha256: hash });
    return { document: existing, duplicateUpload: true, message: 'This exact file was already uploaded (same SHA-256). Existing document returned; no duplicate records created.' };
  }

  const id = uid();
  let stored: Awaited<ReturnType<typeof saveUploadedFile>>;
  try {
    stored = await saveUploadedFile(file.path, file.originalname, id, buf);
  } catch (e) {
    try { fs.unlinkSync(file.path); } catch {}
    throw e;
  }
  logger.info('document stored', {
    id,
    original_name: file.originalname,
    bytes: buf.length,
    provider: stored.provider,
    storage_key: stored.storageKey,
  });

  const doc: DocumentRecord = {
    id,
    filename: stored.storedName,
    original_name: file.originalname,
    storage_path: stored.storagePath,
    storage_provider: stored.provider,
    storage_key: stored.storageKey,
    sha256: hash,
    doc_type: (docTypeInput as any) || 'unknown',
    status: 'uploaded',
    parser: null,
    account_name: accountNameInput || null,
    payment_method: null,
    currency: 'INR',
    error: null,
    row_count: 0,
    created_at: new Date().toISOString(),
  };

  try {
    await db.prepare(`INSERT INTO documents (id, filename, original_name, storage_path, storage_provider, storage_key, sha256, doc_type, status, parser, account_name, payment_method, currency, error, row_count, created_at)
      VALUES (@id, @filename, @original_name, @storage_path, @storage_provider, @storage_key, @sha256, @doc_type, @status, @parser, @account_name, @payment_method, @currency, @error, @row_count, @created_at)
      ON CONFLICT (id) DO NOTHING`).run(doc as any);
  } catch (e) {
    // Don't leave an orphaned Cloudinary asset if the DB insert fails.
    await deleteStoredFile(doc).catch(() => {});
    throw e;
  }

  // process immediately (async in effect but awaited here; status exposed)
  const result = await processDocument(id);
  const fresh = await db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as DocumentRecord;
  return { document: fresh, duplicateUpload: false, ...result };
}

export async function processDocument(documentId: string) {
  const doc = await db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId) as DocumentRecord | undefined;
  if (!doc) throw new Error('Document not found');
  await db.prepare(`UPDATE documents SET status='processing', error=NULL WHERE id=?`).run(documentId);
  logger.info('document processing started', {
    id: documentId,
    original_name: doc.original_name,
    provider: doc.storage_provider,
  });
  let cleanup = async () => {};
  try {
    const materialized = await materializeDocument(doc);
    cleanup = materialized.cleanup;
    const parsed = await parseDocument(materialized.filePath, doc.original_name);

    // update doc metadata
    const finalType = doc.doc_type === 'unknown' ? parsed.detectedType : doc.doc_type;
    const paymentMethod = parsed.paymentMethod || (finalType === 'credit_card_statement' ? 'credit_card' : finalType === 'bank_statement' ? 'bank_account' : finalType === 'payment_export' ? 'payment_gateway' : null);
    const accountName = doc.account_name || parsed.accountName;
    await db.prepare(`UPDATE documents SET status='parsed', parser=?, doc_type=?, account_name=?, payment_method=?, currency=?, row_count=?, error=? WHERE id=?`)
      .run(parsed.parser, finalType, accountName, paymentMethod, parsed.currency, parsed.rows.length, parsed.warnings.join(' | ') || null, documentId);

    // store raw extractions (idempotent via unique constraint)
    await db.transaction(async (tx) => {
      const insertRaw = tx.prepare(`INSERT INTO raw_extractions
        (id, document_id, page_or_sheet, row_index, raw_payload, original_date_text, original_amount_text, description, reference_number, parse_warnings, content_hash, created_at)
        VALUES (@id, @document_id, @page_or_sheet, @row_index, @raw_payload::jsonb, @original_date_text, @original_amount_text, @description, @reference_number, @parse_warnings::jsonb, @content_hash, NOW())
        ON CONFLICT (document_id, row_index, content_hash) DO NOTHING`);
      for (const r of parsed.rows) {
        await insertRaw.run({
          id: r.id,
          document_id: documentId,
          page_or_sheet: r.page_or_sheet,
          row_index: r.row_index,
          raw_payload: JSON.stringify(r.raw_payload || {}),
          original_date_text: r.original_date_text ?? null,
          original_amount_text: r.original_amount_text ?? null,
          description: r.description ?? null,
          reference_number: r.reference_number ?? null,
          parse_warnings: JSON.stringify(r.parse_warnings || []),
          content_hash: (r as any).content_hash,
        });
      }
    });

    // normalize into transactions
    const norm = await normalizeAndStore(documentId);

    // run reconciliation across all docs
    const recon = await runReconciliation();

    logger.info('document processed', {
      id: documentId,
      parser: parsed.parser,
      detected_type: parsed.detectedType,
      rows: parsed.rows.length,
      warnings: parsed.warnings.length,
      transactions_inserted: norm.inserted,
      transactions_skipped: norm.skipped,
    });

    return {
      parsedRows: parsed.rows.length,
      parser: parsed.parser,
      detectedType: parsed.detectedType,
      warnings: parsed.warnings,
      normalization: norm,
      reconciliation: recon,
    };
  } catch (e: any) {
    logger.error(`document processing failed: ${documentId}`, e);
    await db.prepare(`UPDATE documents SET status='failed', error=? WHERE id=?`).run(e.message || String(e), documentId);
    throw e;
  } finally {
    await cleanup();
  }
}

export async function commitDocument(documentId: string) {
  const doc = await db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId) as any;
  if (!doc) throw new Error('Document not found');
  await db.prepare(`UPDATE documents SET status='committed' WHERE id=?`).run(documentId);
  const counts = await db.prepare(`SELECT 
    SUM(CASE WHEN review_status='approved' THEN 1 ELSE 0 END) as approved,
    SUM(CASE WHEN review_status='pending' THEN 1 ELSE 0 END) as pending,
    COUNT(*) as total FROM transactions WHERE document_id=?`).get(documentId) as any;
  return { ok: true, ...counts };
}

export async function getDocumentWithRows(documentId: string) {
  const doc = await db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId) as any;
  if (!doc) return null;
  const raws = (await db.prepare(`SELECT * FROM raw_extractions WHERE document_id = ? ORDER BY row_index ASC`).all(documentId)).map((r: any) => ({
    ...r,
    raw_payload: typeof r.raw_payload === 'string' ? JSON.parse(r.raw_payload) : (r.raw_payload || {}),
    parse_warnings: typeof r.parse_warnings === 'string' ? JSON.parse(r.parse_warnings || '[]') : (r.parse_warnings || []),
  }));
  const transactions = await db.prepare(`SELECT t.*, r.row_index as row_index FROM transactions t LEFT JOIN raw_extractions r ON r.id = t.raw_extraction_id WHERE t.document_id = ? ORDER BY r.row_index ASC`).all(documentId);
  return { ...doc, raw_extractions: raws, transactions };
}
