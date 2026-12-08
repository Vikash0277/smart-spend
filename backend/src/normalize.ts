import { db } from './db';
import { uid, parseDate, parseAmount, normalizeMerchant, maskAccount, contentHash, round2 } from './utils';
import { categorizeWithRules, getEnabledRules } from './categorization';
import { DocumentRecord, RawExtraction, TxType } from './types';

function inferTxType(description: string, amount: number, docType: string): TxType {
  const d = description.toUpperCase();
  if (/REFUND|REVERSAL|CHARGEBACK|REFUNDED/.test(d)) return 'refund';
  if (/CREDIT CARD PAYMENT|CC PAYMENT|CARD PAYMENT|BILLDESK CC|AUTOPAY CC|CC BILL|CARD BILL|PAYMENT THANK YOU|PAYMENT RECEIVED/.test(d)) return 'transfer';
  if (/NEFT|IMPS|RTGS|TRANSFER|TRF TO|TRF FROM|SELF TRANSFER|TO SELF|FROM SELF|FUND TRANSFER/.test(d)) {
    // could be transfer; keep as transfer
    return 'transfer';
  }
  if (/FEE|CHARGE|GST|INTEREST|LATE FEE|ANNUAL FEE|FINANCE CHARGE|SERVICE CHARGE|MARKUP/.test(d) && amount < 0) return 'fee';
  if (amount < 0) return 'debit';
  if (amount > 0) {
    // on credit card statement, positive often means payment/refund (money in to card)
    if (docType === 'credit_card_statement') {
      if (/PAYMENT/.test(d)) return 'transfer';
      return 'credit';
    }
    return 'credit';
  }
  return 'other';
}

function inferPaymentMethod(docType: string, accountName: string | null): string {
  if (docType === 'credit_card_statement') return 'credit_card';
  if (docType === 'payment_export') return 'payment_gateway';
  if (docType === 'bank_statement') return 'bank_account';
  return 'unknown';
}

export async function normalizeAndStore(documentId: string) {
  const doc = await db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId) as DocumentRecord | undefined;
  if (!doc) throw new Error('Document not found');
  const raws = await db.prepare('SELECT * FROM raw_extractions WHERE document_id = ? ORDER BY row_index ASC').all(documentId) as any[];
  const rules = await getEnabledRules();

  let inserted = 0;
  let skipped = 0;
  await db.transaction(async (tx) => {
    const insert = tx.prepare(`
      INSERT INTO transactions (
        id, document_id, raw_extraction_id, transaction_date, original_date_text, description, merchant_normalized,
        amount, currency, transaction_type, category, payment_method, account_name_masked, reference_number,
        source_row_ref, confidence_score, categorization_reason, review_status, is_excluded_from_spend, exclude_reason,
        linked_transaction_id, notes, content_hash, created_at, updated_at
      ) VALUES (
        @id, @document_id, @raw_extraction_id, @transaction_date, @original_date_text, @description, @merchant_normalized,
        @amount, @currency, @transaction_type, @category, @payment_method, @account_name_masked, @reference_number,
        @source_row_ref, @confidence_score, @categorization_reason, @review_status, @is_excluded_from_spend, @exclude_reason,
        @linked_transaction_id, @notes, @content_hash, NOW(), NOW()
      ) ON CONFLICT (document_id, content_hash) DO NOTHING
    `);
    for (const raw of raws) {
      const payload = typeof raw.raw_payload === 'string' ? JSON.parse(raw.raw_payload) : (raw.raw_payload || {});
      // parse from stored original text (reliable/auditable)
      const pd = parseDate(raw.original_date_text);
      const dateIso: string | null = pd.iso;
      const dateWarn: string | undefined = pd.warning;
      const pa = parseAmount(raw.original_amount_text);
      let amount: number | null = pa.value;
      const amtWarn: string | undefined = pa.warning;

      const description = (raw.description || payload.description || 'Unknown transaction').toString().trim();
      const reference = raw.reference_number || payload.reference || payload.ref || null;
      const warnings: string[] = typeof raw.parse_warnings === 'string' ? JSON.parse(raw.parse_warnings || '[]') : (raw.parse_warnings || []);
      if (dateWarn && !warnings.includes(dateWarn)) warnings.push(dateWarn);
      if (amtWarn && !warnings.includes(amtWarn)) warnings.push(amtWarn);

      if (amount === null) {
        skipped++;
        continue; // cannot normalize without amount
      }
      amount = round2(amount);
      // Credit card statements often show purchases as positive numbers; treat as outflow unless clearly a payment/refund/credit.
      if (doc.doc_type === 'credit_card_statement' && amount > 0) {
        const upper = description.toUpperCase();
        const isPaymentOrRefund = /PAYMENT RECEIVED|PAYMENT THANK YOU|REFUND|REVERSAL|CASHBACK|CREDIT ADJUSTMENT/.test(upper);
        if (!isPaymentOrRefund) {
          amount = -Math.abs(amount);
        }
      }
      const txType = inferTxType(description, amount, doc.doc_type);
      const merchant = normalizeMerchant(description) || null;
      const cat = categorizeWithRules(rules, description, merchant, txType, amount);

      // review status: low confidence, missing date, warnings => pending
      let review: 'pending' | 'approved' = 'approved';
      let confidence = cat.confidence;
      if (!dateIso) { review = 'pending'; confidence = Math.min(confidence, 0.4); }
      if (warnings.length > 0) { review = 'pending'; confidence = Math.min(confidence, 0.6); }
      if (cat.confidence < 0.6) { review = 'pending'; }
      if (txType === 'transfer') { review = 'pending'; } // transfers/cc payments need reconciliation review

      const accountMasked = maskAccount(doc.account_name) || (doc.payment_method === 'credit_card' ? 'Credit Card' : doc.payment_method === 'bank_account' ? 'Bank Account' : null);
      const sourceRowRef = `${doc.original_name}#${raw.page_or_sheet || 'row'}:${raw.row_index}`;
      const cHash = contentHash([doc.id, raw.row_index, dateIso, description, amount, reference]);

      const info = await insert.run({
        id: uid(),
        document_id: doc.id,
        raw_extraction_id: raw.id,
        transaction_date: dateIso,
        original_date_text: raw.original_date_text,
        description,
        merchant_normalized: merchant,
        amount,
        currency: doc.currency || 'INR',
        transaction_type: txType,
        category: cat.category,
        payment_method: doc.payment_method || inferPaymentMethod(doc.doc_type, doc.account_name),
        account_name_masked: accountMasked,
        reference_number: reference,
        source_row_ref: sourceRowRef,
        confidence_score: round2(confidence),
        categorization_reason: cat.reason,
        review_status: review,
        is_excluded_from_spend: false,
        exclude_reason: null,
        linked_transaction_id: null,
        notes: warnings.length ? `Parse warnings: ${warnings.join('; ')}` : null,
        content_hash: cHash,
      });
      if (info.changes > 0) inserted++; else skipped++;
    }
  });
  return { inserted, skipped, total: raws.length };
}
