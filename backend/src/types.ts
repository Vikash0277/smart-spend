export type DocumentType = 'bank_statement' | 'credit_card_statement' | 'payment_export' | 'unknown';
export type DocStatus = 'uploaded' | 'processing' | 'parsed' | 'committed' | 'failed';
export type ReviewStatus = 'pending' | 'approved' | 'rejected';
export type TxType = 'debit' | 'credit' | 'refund' | 'transfer' | 'fee' | 'other';
export type MatchType = 'duplicate' | 'cc_bill_payment' | 'internal_transfer' | 'refund';
export type MatchStatus = 'suggested' | 'accepted' | 'rejected';

export interface RawExtraction {
  id: string;
  document_id: string;
  page_or_sheet: string | null;
  row_index: number;
  raw_payload: Record<string, any>;
  original_date_text: string | null;
  original_amount_text: string | null;
  description: string | null;
  reference_number: string | null;
  parse_warnings: string[];
}

export interface NormalizedTransaction {
  id: string;
  document_id: string;
  raw_extraction_id: string | null;
  transaction_date: string | null; // ISO yyyy-mm-dd
  original_date_text: string | null;
  description: string;
  merchant_normalized: string | null;
  amount: number; // signed: negative = expense/outflow, positive = income/inflow
  currency: string;
  transaction_type: TxType;
  category: string | null;
  payment_method: string | null;
  account_name_masked: string | null;
  reference_number: string | null;
  source_row_ref: string | null;
  confidence_score: number; // 0-1
  review_status: ReviewStatus;
  is_excluded_from_spend: boolean;
  exclude_reason: string | null;
  linked_transaction_id: string | null;
  notes: string | null;
  content_hash: string;
}

export interface DocumentRecord {
  id: string;
  filename: string;
  original_name: string;
  storage_path: string;
  storage_provider: 'local' | 'cloudinary';
  storage_key: string | null;
  sha256: string;
  doc_type: DocumentType;
  status: DocStatus;
  parser: string | null;
  account_name: string | null;
  payment_method: string | null;
  currency: string;
  error: string | null;
  row_count: number;
  created_at: string;
}

export interface CategoryRule {
  id: string;
  pattern: string;
  match_field: 'description' | 'merchant' | 'any';
  category: string;
  priority: number;
  enabled: boolean;
  created_from_correction: boolean;
  created_at: string;
}

export interface ReconciliationMatch {
  id: string;
  transaction_id_a: string;
  transaction_id_b: string;
  match_type: MatchType;
  score: number;
  reason: string;
  status: MatchStatus;
  created_at: string;
}
