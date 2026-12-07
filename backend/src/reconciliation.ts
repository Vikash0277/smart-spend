import { db } from './db';
import { uid, round2 } from './utils';
import { ReconciliationMatch } from './types';

function daysBetween(a: string | null, b: string | null): number {
  if (!a || !b) return 999;
  const da = new Date(a).getTime();
  const dbt = new Date(b).getTime();
  if (isNaN(da) || isNaN(dbt)) return 999;
  return Math.abs(da - dbt) / (1000 * 60 * 60 * 24);
}

function norm(s: string | null | undefined) {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function descSimilarity(a: string, b: string): number {
  const ta = new Set(norm(a).split(' ').filter((x) => x.length > 2));
  const tb = new Set(norm(b).split(' ').filter((x) => x.length > 2));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / Math.max(ta.size, tb.size);
}

async function upsertMatch(a: string, b: string, type: ReconciliationMatch['match_type'], score: number, reason: string) {
  // canonical order to avoid dup pairs
  const [x, y] = a < b ? [a, b] : [b, a];
  const exists = await db.prepare('SELECT id, status FROM reconciliation_matches WHERE transaction_id_a = ? AND transaction_id_b = ? AND match_type = ?').get(x, y, type) as any;
  if (exists) return exists.id as string;
  const id = uid();
  await db.prepare(`INSERT INTO reconciliation_matches (id, transaction_id_a, transaction_id_b, match_type, score, reason, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'suggested', NOW())
    ON CONFLICT (transaction_id_a, transaction_id_b, match_type) DO NOTHING`).run(id, x, y, type, round2(score), reason);
  return id;
}

async function markExcluded(txId: string, reason: string, linkedId: string | null) {
  await db.prepare(`UPDATE transactions SET is_excluded_from_spend = true, exclude_reason = ?, linked_transaction_id = COALESCE(linked_transaction_id, ?), review_status = 'pending', updated_at = NOW() WHERE id = ?`)
    .run(reason, linkedId, txId);
}

export async function runReconciliation() {
  const txs = await db.prepare(`SELECT t.*, d.doc_type, d.original_name, d.account_name FROM transactions t JOIN documents d ON d.id = t.document_id ORDER BY t.transaction_date ASC`).all() as any[];
  let created = 0;

  // 1) Duplicates: same amount+date+similar desc across different docs OR same doc re-uploaded handled by hash; but also within/across docs
  for (let i = 0; i < txs.length; i++) {
    for (let j = i + 1; j < txs.length; j++) {
      const a = txs[i], b = txs[j];
      if (a.id === b.id) continue;
      if (Math.abs(a.amount - b.amount) > 0.01) continue;
      const dayDiff = daysBetween(a.transaction_date, b.transaction_date);
      if (dayDiff > 2) continue;
      const sim = descSimilarity(a.description, b.description);
      const refMatch = a.reference_number && b.reference_number && a.reference_number === b.reference_number;
      const sameDoc = a.document_id === b.document_id;
      // cross-doc duplicate or same-doc suspicious duplicate
      if (refMatch || sim >= 0.6 || (dayDiff === 0 && sim >= 0.35)) {
        const score = (refMatch ? 0.5 : 0) + (dayDiff === 0 ? 0.25 : 0.1) + sim * 0.25;
        if (score >= 0.5) {
          const reason = `Possible duplicate: amount ${a.amount} ${a.currency}, date diff ${dayDiff}d, desc similarity ${Math.round(sim * 100)}%, refMatch=${!!refMatch}, sameDoc=${sameDoc}. Sources: ${a.source_row_ref} vs ${b.source_row_ref}`;
          await upsertMatch(a.id, b.id, 'duplicate', Math.min(0.99, score), reason);
          created++;
          // mark as pending review (not auto-excluded) - keep both visible; avoid duplicate note text
          await db.prepare(`UPDATE transactions SET review_status = 'pending',
            notes = CASE WHEN COALESCE(notes,'') LIKE '%Flagged as possible duplicate%' THEN notes ELSE COALESCE(notes,'') || ? END,
            updated_at = NOW() WHERE id IN (?, ?) AND review_status != 'rejected'`)
            .run(' | Flagged as possible duplicate', a.id, b.id);
        }
      }
    }
  }

  // 2) Credit card bill payments (bank side) vs card statement payments/purchases
  const bankPayments = txs.filter((t) => t.doc_type === 'bank_statement' && t.amount < 0 && /CREDIT CARD|CC PAYMENT|CARD PAYMENT|BILLDESK CC|AUTOPAY CC|CC BILL|CARD BILL/.test((t.description || '').toUpperCase()));
  const cardSidePayments = txs.filter((t) => t.doc_type === 'credit_card_statement' && t.amount > 0 && (/PAYMENT|RECEIVED|THANK YOU|AUTOPAY/.test((t.description || '').toUpperCase()) || t.transaction_type === 'transfer' || t.transaction_type === 'credit'));
  const cardPurchases = txs.filter((t) => t.doc_type === 'credit_card_statement' && t.amount < 0 && t.transaction_type !== 'transfer');

  for (const bp of bankPayments) {
    // match to card-side payment (positive on card statement)
    let matched = false;
    for (const cp of cardSidePayments) {
      if (Math.abs(Math.abs(bp.amount) - Math.abs(cp.amount)) > 1.0) continue;
      const dayDiff = daysBetween(bp.transaction_date, cp.transaction_date);
      if (dayDiff > 5) continue;
      const reason = `Credit card bill payment (bank) matched to card-statement payment/credit. Bank outflow ${bp.amount} on ${bp.transaction_date} <-> card inflow ${cp.amount} on ${cp.transaction_date} (${dayDiff}d apart). This prevents double-counting: card purchases are the real spend; the bank bill payment is a transfer.`;
      await upsertMatch(bp.id, cp.id, 'cc_bill_payment', 0.95 - dayDiff * 0.02, reason);
      // Exclude the bank-side bill payment from spend totals; keep both records
      await markExcluded(bp.id, 'Excluded from spend: credit card bill payment (card purchases counted separately)', cp.id);
      await markExcluded(cp.id, 'Excluded from spend/income: credit card bill payment settlement (transfer)', bp.id);
      // also mark category/type
      await db.prepare(`UPDATE transactions SET transaction_type='transfer', category='Credit Card Payment', updated_at=NOW() WHERE id IN (?, ?)`).run(bp.id, cp.id);
      matched = true;
      created++;
    }

    if (!matched) {
      // try to match against sum of card purchases (approximate bill) within same month window
      const windowPurchases = cardPurchases.filter((p) => daysBetween(p.transaction_date, bp.transaction_date) <= 35);
      const sum = round2(windowPurchases.reduce((s, p) => s + Math.abs(p.amount), 0));
      if (windowPurchases.length > 0 && Math.abs(sum - Math.abs(bp.amount)) <= Math.max(5, sum * 0.05)) {
        // link to the largest/most recent purchase as representative, but note it's a bill-total match
        const rep = windowPurchases[windowPurchases.length - 1];
        const reason = `Credit card bill payment (bank) of ${Math.abs(bp.amount)} matches card purchases total ${sum} (${windowPurchases.length} purchases) within 35d window. Bank payment excluded from spend to avoid double-counting card purchases.`;
        await upsertMatch(bp.id, rep.id, 'cc_bill_payment', 0.75, reason);
        await markExcluded(bp.id, 'Excluded from spend: credit card bill payment (matched to card purchases total; purchases counted separately)', rep.id);
        await db.prepare(`UPDATE transactions SET transaction_type='transfer', category='Credit Card Payment', updated_at=NOW() WHERE id = ?`).run(bp.id);
        created++;
      } else {
        // still flag as likely CC payment transfer for review
        await db.prepare(`UPDATE transactions SET transaction_type='transfer', category='Credit Card Payment', review_status='pending',
          notes=CASE WHEN COALESCE(notes,'') LIKE '%likely credit card bill payment%' THEN notes ELSE COALESCE(notes,'') || ' | Detected as likely credit card bill payment; verify no double-count with card statement.' END,
          updated_at=NOW() WHERE id=?`).run(bp.id);
        await markExcluded(bp.id, 'Excluded from spend (pending confirmation): likely credit card bill payment', null);
      }
    }
  }

  // 3) Internal transfers: matching outflow/inflow across different accounts
  for (let i = 0; i < txs.length; i++) {
    for (let j = i + 1; j < txs.length; j++) {
      const a = txs[i], b = txs[j];
      if (a.document_id === b.document_id) continue;
      if (a.amount === 0 || b.amount === 0) continue;
      // one negative, one positive, same absolute amount
      if (!(a.amount < 0 && b.amount > 0) && !(a.amount > 0 && b.amount < 0)) continue;
      if (Math.abs(Math.abs(a.amount) - Math.abs(b.amount)) > 0.01) continue;
      const dayDiff = daysBetween(a.transaction_date, b.transaction_date);
      if (dayDiff > 3) continue;
      const aText = (a.description || '').toUpperCase();
      const bText = (b.description || '').toUpperCase();
      const transferLike = /TRANSFER|NEFT|IMPS|RTGS|UPI|SELF|TRF/.test(aText) || /TRANSFER|NEFT|IMPS|RTGS|UPI|SELF|TRF/.test(bText);
      const refMatch = a.reference_number && b.reference_number && a.reference_number === b.reference_number;
      const sim = descSimilarity(a.description, b.description);
      if (transferLike || refMatch || sim >= 0.4 || dayDiff <= 1) {
        const score = 0.5 + (refMatch ? 0.25 : 0) + (transferLike ? 0.15 : 0) + (dayDiff === 0 ? 0.1 : 0);
        const reason = `Possible internal transfer: ${a.amount} (${a.original_name}) <-> ${b.amount} (${b.original_name}), date diff ${dayDiff}d, refMatch=${!!refMatch}, transferLike=${transferLike}. Both sides preserved; excluded from spend totals to avoid double-counting.`;
        await upsertMatch(a.id, b.id, 'internal_transfer', Math.min(0.99, score), reason);
        await markExcluded(a.id, 'Excluded from spend: internal transfer (matched counterpart)', b.id);
        await markExcluded(b.id, 'Excluded from spend: internal transfer (matched counterpart)', a.id);
        await db.prepare(`UPDATE transactions SET transaction_type='transfer', category=CASE WHEN category IS NULL OR category='Others' THEN 'Transfers' ELSE category END, updated_at=NOW() WHERE id IN (?, ?)`).run(a.id, b.id);
        created++;
      }
    }
  }

  // 4) Refunds/reversals linked to original purchase
  const refunds = txs.filter((t) => t.amount > 0 && (t.transaction_type === 'refund' || /REFUND|REVERSAL|CHARGEBACK/.test((t.description || '').toUpperCase())));
  const purchases = txs.filter((t) => t.amount < 0 && t.transaction_type !== 'transfer');
  for (const r of refunds) {
    for (const p of purchases) {
      if (Math.abs(Math.abs(r.amount) - Math.abs(p.amount)) > 0.01) continue;
      const dayDiff = daysBetween(r.transaction_date, p.transaction_date);
      if (dayDiff > 30) continue;
      const sim = descSimilarity(r.description, p.description);
      const refMatch = r.reference_number && p.reference_number && r.reference_number === p.reference_number;
      if (sim >= 0.25 || refMatch || dayDiff <= 7) {
        const score = 0.45 + sim * 0.3 + (refMatch ? 0.2 : 0) + (dayDiff <= 3 ? 0.1 : 0);
        const reason = `Refund/reversal ${r.amount} on ${r.transaction_date} possibly matches purchase ${p.amount} on ${p.transaction_date} (desc sim ${Math.round(sim * 100)}%, ${dayDiff}d apart). Linked for net-spend clarity; both preserved.`;
        await upsertMatch(r.id, p.id, 'refund', Math.min(0.99, score), reason);
        await db.prepare(`UPDATE transactions SET transaction_type='refund', category='Refunds', linked_transaction_id=?, review_status='pending', updated_at=NOW() WHERE id=?`).run(p.id, r.id);
        created++;
      }
    }
  }

  return { matchesCreated: created };
}
