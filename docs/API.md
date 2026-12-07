# SmartSpend API (concise)

Base URL: `http://localhost:4000/api`

## Health
- `GET /health` → `{ ok, service }`

## Documents / ingestion
- `POST /documents/upload` (multipart form)
  - fields: `file` (csv/xlsx/xls/pdf), `doc_type?` (`bank_statement|credit_card_statement|payment_export|unknown`), `account_name?`
  - parses + normalizes + runs reconciliation; returns `{ document, duplicateUpload, parsedRows, warnings, normalization, reconciliation }`
  - **idempotent**: same file SHA-256 returns existing document (no duplicate records)
- `GET /documents` → list documents with counts
- `GET /documents/:id` → document + raw_extractions + transactions
- `GET /documents/:id/preview` → normalized transactions for preview
- `POST /documents/:id/commit` → marks document committed (returns approved/pending counts)
- `POST /documents/:id/reprocess` → rebuilds raw+normalized rows for document (idempotent rebuild)
- `DELETE /documents/:id` → deletes document and its rows (removes stored file)

## Transactions (ledger)
- `GET /transactions` query params: `q, category, account, type, review_status, date_from, date_to, doc_id, excluded, limit, offset`
  - returns `{ total, limit, offset, transactions[] }`
- `GET /transactions/export` (same filters) → CSV download
- `PATCH /transactions/:id` body: any of `{ description, merchant_normalized, category, transaction_type, review_status, is_excluded_from_spend, notes, transaction_date, amount }`
- `POST /transactions/bulk-categorize` body: `{ ids: string[], category: string, learn_rule?: boolean }`
- `POST /transactions/:id/correct-category` body: `{ category: string, learn_rule?: boolean }` (sets approved + confidence=1, optionally learns rule)

## Review / reconciliation
- `GET /review` → `{ pendingTransactions[], suggestedMatches[] }`
- `POST /reconciliation/run` → re-run matching across all transactions
- `POST /reconciliation/:id/accept` → accept suggested match (applies exclusion/linking rules by type; preserves both records)
- `POST /reconciliation/:id/reject` → reject suggested match

## Rules & categories
- `GET /categories` → category list
- `GET /rules` → list rules
- `POST /rules` body: `{ pattern, match_field: 'any'|'description'|'merchant', category, priority }`
- `PATCH /rules/:id` body: `{ pattern?, match_field?, category?, priority?, enabled? }`
- `DELETE /rules/:id`

## Analytics
- `GET /analytics/summary` query params: `date_from, date_to, account, payment_method, category`
  - returns totals (income/expenses/net, counted txns), pending count/value, `byCategory`, `byMonth`, `byAccount`, `byMerchant`, filter options, and explicit calculation rules.

## Notes
- Money is stored as signed decimal (negative = outflow/expense, positive = inflow/income).
- Dashboard totals count **approved, non-excluded** transactions only.
- `is_excluded_from_spend` is used for confirmed/internal transfers, CC bill payments matched to card purchases, and confirmed duplicates (to prevent double-counting) while preserving records.