# SmartSpend — Architecture & Design Decisions

## Goals (from assignment)
- Reliable ingestion of messy bank/CC/payment documents (CSV/XLSX/PDF).
- Normalize into one auditable ledger; preserve raw source + source row/page.
- Prevent double-counting (esp. CC bill payment vs card purchases) while preserving both sides.
- Reviewable automation (confidence, suggestions, no silent deletes).

## High-level architecture

```text
[React/Vite UI]
   |  (REST /api, Vite proxy in dev)
[Express API + services]
   |-- ingestion/parsers  (csv | xlsx | pdf)  -> raw_extractions
   |-- normalization      (dates/amounts/sign/type/merchant) -> transactions
   |-- categorization     (rule engine + learned rules) -> category/confidence/review
   |-- reconciliation     (dup/transfer/cc-bill/refund) -> matches + exclusion/link flags
   |-- analytics          (SQL aggregates over approved, non-excluded)
[SQLite DB (default) / Postgres-ready schema]
[uploads/ file storage] + [data/smartspend.db]
```

## Modules (backend)
- `parsers/index.ts` — **parser abstraction** per format. Each returns `RawExtraction[]` + detected type/account/currency/warnings. Header detection handles varying column names; debit/credit split columns supported; noise rows (opening/closing/total) skipped. PDF uses text extraction + heuristic date/amount line parsing and surfaces warnings when layout is unsupported.
- `services.ts` — orchestration: store file, fingerprint (sha256), parse, persist raw rows, normalize, run reconciliation, expose preview/commit/reprocess. Re-upload of identical bytes is idempotent.
- `normalize.ts` — maps raw -> canonical ledger: parses dates/amounts (multi-format), infers type, masks account, computes confidence + review status, stable content hash for idempotent inserts.
- `categorization.ts` — deterministic priority rules (seeded) + `learnRuleFromCorrection()`; confidence scoring; unknown/low-confidence => pending.
- `reconciliation.ts` — suggests matches (scored) for duplicates, CC bill payments, internal transfers, refunds; marks exclusions/links; never deletes.
- `db.ts` — schema/init (SQLite). `schema.postgres.sql` mirrors the model for Postgres.

## Data model (core)
- `documents` — file metadata, sha256, type, status, parser, account, error.
- `raw_extractions` — per-row/page raw payload + original date/amount text + warnings + source ref; UNIQUE(doc,row,content_hash).
- `transactions` — normalized ledger row linked to raw+document; signed amount, currency, type, category, masked account, reference, source_row_ref, confidence_score, review_status, `is_excluded_from_spend`, exclude_reason, linked_transaction_id; UNIQUE(doc,content_hash).
- `category_rules` — pattern/match_field/category/priority/enabled/created_from_correction.
- `reconciliation_matches` — pair, match_type, score, reason, status (suggested/accepted/rejected).

## Key design decisions

### 1) Auditability & traceability
- Original file bytes stored on disk; `sha256` recorded.
- Raw extracted row kept (`raw_extractions.raw_payload`, original date/amount text, page/sheet/row). Normalized tx keeps `source_row_ref` and FK to raw+document.
- Reprocessing/edits do not destroy source; exclusions are flags with reasons, not deletions.

### 2) Idempotency / no duplicate records
- Document-level: unique by `sha256` (re-upload returns existing).
- Raw/tx-level: UNIQUE constraints on `(document_id, row_index, content_hash)` / `(document_id, content_hash)` + `INSERT OR IGNORE`.

### 3) Amount sign convention
- **Negative = money out (expense/debit), Positive = money in (income/credit/refund/payment-in).**
- Debit/credit split columns mapped to signed amount. CC-statement purchases (often shown positive) are normalized to outflow unless clearly a payment/refund/credit.
- Stored as REAL/decimal (rounded to 2dp for money ops; Postgres schema uses NUMERIC).

### 4) Double-count prevention (critical)
- **Rule:** dashboard totals = `approved AND NOT is_excluded_from_spend`.
- **CC bill payment:** bank outflow matching card-statement payment/credit (or card purchase total window) => both marked `transfer/Credit Card Payment`, `is_excluded_from_spend=true`, linked, reason recorded. **Card purchases remain the spend**; the bank payment is preserved but excluded.
- **Internal transfer:** matched in/out across accounts => excluded, both preserved/linked.
- **Duplicates:** suggested; on accept, the duplicate row is excluded (one kept) and linked; never auto-deleted.
- **Refunds:** linked to purchase; both preserved (net clarity). Uncertain cases stay `suggested/pending`.

### 5) Categorization
- Deterministic, explainable rules (no external AI required). Confidence drives review queue. Manual correction can persist a learned rule (auditable, editable/disableable).

### 6) Review-first safety
- Unparseable dates/amounts, low confidence, transfers, and reconciliation candidates => `pending`/suggested. User confirms; system does not silently delete or miscount.

### 7) Parser isolation
- Format-specific parsing behind a common interface; adding a bank layout = add/extend a parser or mapping, not scatter conditionals. Generic matrix/header detection handles common variants.

## Tradeoffs / known limitations
- PDF parsing is heuristic and text-layer dependent (scanned PDFs need OCR). Mitigated by warnings + CSV/XLSX path + review.
- SQLite default for zero-config local run; Postgres schema provided for production migration.
- Reconciliation uses deterministic heuristics (amount/date window/desc similarity/ref) and queues uncertainty for review rather than over-automating.
- No auth/multi-user (optional per assignment).

## Security/robustness notes
- Parameterized SQL everywhere; file type/size limits; CORS scoped; original files stored outside static serving; errors surfaced per-document. (For production: add auth, virus scanning, encryption at rest, stricter PII masking.)