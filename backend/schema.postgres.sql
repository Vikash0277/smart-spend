-- SmartSpend Postgres-ready schema (reference for migration from SQLite)
-- Use NUMERIC for money, TIMESTAMPTZ for timestamps, BOOLEAN for flags.

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  original_name TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  storage_provider TEXT NOT NULL DEFAULT 'local',
  storage_key TEXT,
  sha256 TEXT NOT NULL,
  doc_type TEXT NOT NULL DEFAULT 'unknown',
  status TEXT NOT NULL DEFAULT 'uploaded',
  parser TEXT,
  account_name TEXT,
  payment_method TEXT,
  currency TEXT NOT NULL DEFAULT 'INR',
  error TEXT,
  row_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_documents_sha256 ON documents(sha256);

CREATE TABLE IF NOT EXISTS raw_extractions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_or_sheet TEXT,
  row_index INTEGER NOT NULL,
  raw_payload JSONB NOT NULL,
  original_date_text TEXT,
  original_amount_text TEXT,
  description TEXT,
  reference_number TEXT,
  parse_warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  content_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(document_id, row_index, content_hash)
);
CREATE INDEX IF NOT EXISTS idx_raw_doc ON raw_extractions(document_id);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  raw_extraction_id TEXT REFERENCES raw_extractions(id) ON DELETE SET NULL,
  transaction_date DATE,
  original_date_text TEXT,
  description TEXT NOT NULL,
  merchant_normalized TEXT,
  amount NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  transaction_type TEXT NOT NULL,
  category TEXT,
  payment_method TEXT,
  account_name_masked TEXT,
  reference_number TEXT,
  source_row_ref TEXT,
  confidence_score NUMERIC(4,3) NOT NULL DEFAULT 0,
  review_status TEXT NOT NULL DEFAULT 'pending',
  is_excluded_from_spend BOOLEAN NOT NULL DEFAULT FALSE,
  exclude_reason TEXT,
  linked_transaction_id TEXT,
  notes TEXT,
  content_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(document_id, content_hash)
);
CREATE INDEX IF NOT EXISTS idx_tx_doc ON transactions(document_id);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(transaction_date);
CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category);
CREATE INDEX IF NOT EXISTS idx_tx_review ON transactions(review_status);

CREATE TABLE IF NOT EXISTS category_rules (
  id TEXT PRIMARY KEY,
  pattern TEXT NOT NULL,
  match_field TEXT NOT NULL DEFAULT 'any',
  category TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_from_correction BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reconciliation_matches (
  id TEXT PRIMARY KEY,
  transaction_id_a TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  transaction_id_b TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  match_type TEXT NOT NULL,
  score NUMERIC(4,3) NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'suggested',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(transaction_id_a, transaction_id_b, match_type)
);
CREATE INDEX IF NOT EXISTS idx_match_a ON reconciliation_matches(transaction_id_a);
CREATE INDEX IF NOT EXISTS idx_match_b ON reconciliation_matches(transaction_id_b);
