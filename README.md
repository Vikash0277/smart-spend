# SmartSpend — Payment & Credit Card Statement Analyzer

End-to-end web app that ingests bank/credit-card/payment documents (CSV, Excel, PDF), normalizes them into a consistent auditable ledger, detects duplicates/transfers/CC bill payments, and provides a review queue + spend dashboard + transaction tracker.

## What’s implemented

- **Upload & processing**: multi-file upload (`.csv`, `.xls/.xlsx`, `.pdf`), SHA-256 fingerprint for idempotent re-uploads, document type auto-detect (or user override), per-document status/errors, raw-row preview before commit.
- **Parsing (isolated parsers)**: CSV (delimiter/header detection), Excel (worksheet scan + header detection), PDF (text extraction + heuristic line parser). Each parser emits raw rows with `source row/sheet/page`, original date/amount text, and parse warnings.
- **Normalization**: common transaction model (date ISO + original text, signed amount, currency, type, category, masked account, reference, source ref, confidence, review status). Raw extraction is preserved; normalized rows stored separately.
- **Categorization**: deterministic rule engine (priority regex rules) seeded for required categories (Food & Dining, Travel, Shopping, Entertainment, Utilities & Bills, Healthcare, Subscriptions, Rent & Housing, Financial Charges, Cash Withdrawals, Transfers, Income, Credit Card Payment, Refunds, Others). Manual correction + bulk recategorize; “learn rule from correction” saves reusable rules. Low-confidence/unparsed items go to review queue.
- **Reconciliation (critical)**:
  - **Duplicates**: same amount + date window + description similarity / reference match across docs (and re-uploads blocked by file hash). Suggested to user; never auto-deleted.
  - **CC bill payment double-count prevention**: detects bank-side “credit card payment” outflow and matches to card-statement payment/credit (or card purchase total window). **Bank bill payment is marked `transfer` and `excluded_from_spend=true` (both sides preserved/linked)** so card purchases remain the real spend and are not double-counted.
  - **Internal transfers**: matching in/out across accounts (amount/date/ref/keywords) marked transfer + excluded from totals, both preserved.
  - **Refunds/reversals**: opposite-sign match linked to original purchase for net-spend clarity.
  - All matches are surfaced as **suggested** for human review (accept/reject).
- **Dashboard**: total income/expenses/net (approved, non-excluded only), category breakdown, monthly trend, by account/payment method, top merchants, pending-review count/value, filters. Calculation rules shown in UI.
- **Transaction tracker**: search, filters (date/category/account/type/review/excluded), inline edit, bulk recategorize, export filtered CSV.
- **Auditability**: original file stored, raw extraction rows stored, source row reference on every transaction, review status/confidence/exclusion reason persisted.

## Tech stack

- **Frontend**: React + Vite + Tailwind + Recharts + React Router
- **Backend**: Node.js + Express (TypeScript)
- **DB (local default)**: SQLite via `better-sqlite3` (zero-config, runnable). **Postgres-ready schema** provided in `backend/schema.postgres.sql` and `docker-compose.yml` for when you add Postgres.
- **Parsing**: `csv-parse`, `exceljs`, `pdf-parse` (pdf.js text extraction + heuristic row parser)

## Project structure

```text
smart-spend/
  backend/
    src/
      index.ts                 # API server/routes
      db.ts                    # SQLite schema + init (idempotent)
      services.ts              # upload/process/commit orchestration
      parsers/index.ts         # CSV/XLSX/PDF parsers (isolated)
      normalize.ts             # raw -> canonical ledger
      categorization.ts        # rules + learn-from-correction
      reconciliation.ts        # duplicates/transfers/CC bill/refunds
      utils.ts                 # date/amount/hash/mask helpers
      generate-sample-data.ts  # sample dataset generator
    schema.postgres.sql        # Postgres-ready schema (for migration)
    sample-data/               # generated sample inputs
    data/                      # sqlite db (runtime)
    uploads/                   # stored original files (runtime)
  frontend/
    src/
      api.js                   # API client
      App.jsx                  # layout/routes
      pages/                   # Dashboard/Upload/Transactions/Review/Rules
  docker-compose.yml           # Postgres (optional, for later)
  docs/                        # API + architecture notes
```

## Setup & run (local)

### Prerequisites
- Node.js 18+ (tested with Node 24)

### 1) Backend
```bash
cd backend
npm install
# configure env (optional; defaults work)
# copy .env.example to .env if you want to change ports/paths
npm run dev
```
Backend runs at `http://localhost:4000` (API under `/api`).

### 2) Frontend
```bash
cd frontend
npm install
npm run dev
```
Frontend runs at `http://localhost:5173` and proxies `/api` to the backend.

### 3) Generate sample data (optional)
```bash
cd backend
npm run seed:sample
```
Creates sample CSV/XLSX files in `backend/sample-data/` covering: mixed formats, different date styles, CC bill payment (25,000) + matching card purchases, refunds, internal transfer, and a duplicate-copy file.

## Using the app (demo flow)

1. Open **Upload** → upload `sample-data/hdfc_bank_statement.csv` and `sample-data/sbi_credit_card_statement.csv` (and others).
2. Inspect **Extracted preview** (raw/normalized, warnings, confidence, source row ref).
3. Click **Commit** (document marked committed; transactions are already in ledger for review).
4. Open **Review** → accept/reject suggested matches (CC bill payment / transfer / duplicate / refund). Note CC bill payment is excluded from spend but both sides preserved.
5. Open **Transactions** → search/filter/edit, bulk recategorize, export CSV.
6. Open **Dashboard** → see totals (approved, non-excluded) + breakdowns and calculation rules.
7. Open **Rules** → view/disable/add rules; corrections can learn rules.

## Double-counting / reconciliation logic (summary)

- Dashboard totals include only `review_status='approved' AND is_excluded_from_spend=0`.
- A bank “credit card payment” matched to a card payment/purchases is categorized as `Credit Card Payment/transfer` and **excluded from spend**. The card purchases remain counted as expenses. Both records remain in the ledger and are linked.
- Internal self-transfers (matched in/out) are excluded from income/expense totals but preserved.
- Duplicates are flagged; accepting a duplicate excludes the duplicate row (keeps one) while preserving provenance. Re-uploading the exact same file is blocked by SHA-256.
- Refunds are linked to the original purchase (both preserved) for net-spend clarity.

## API reference

See [`docs/API.md`](docs/API.md).

## Architecture & design decisions

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Switching to PostgreSQL (later)

You said you’ll add Postgres later. For now the app runs on SQLite out of the box.
- Use `docker-compose.yml` to start Postgres.
- Apply `backend/schema.postgres.sql` (or port the schema via Prisma migrations).
- Replace the `better-sqlite3` data layer in `backend/src/db.ts` with a Postgres client/Prisma (the rest of the service/parsing logic is isolated behind the same functions).

## Notes / limitations

- PDF parsing is heuristic (text-layer based). Scanned/image PDFs will need OCR; the UI surfaces a warning and you can upload CSV/XLSX exports.
- Categorization is deterministic/rule-based by default (no external AI dependency). An LLM classifier can be added behind the same interface.
- Auth is not included (optional per assignment).
- Currency conversion is not applied; amounts are stored with their currency code.
