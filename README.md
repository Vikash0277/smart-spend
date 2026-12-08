# SmartSpend — Payment & Credit Card Statement Analyzer

End-to-end web app that ingests bank/credit-card/payment documents (CSV, Excel, PDF), normalizes them into a consistent auditable ledger, detects duplicates/transfers/CC bill payments, and provides a review queue + spend dashboard + transaction tracker.

## What’s implemented

- **Upload & processing**: multi-file upload (`.csv`, `.xls/.xlsx`, `.pdf`), SHA-256 fingerprint for idempotent re-uploads, document type auto-detect (or user override), per-document status/errors, raw-row preview before commit.
- **Parsing (isolated parsers)**: CSV (delimiter and header detection, including statement metadata before the header), Excel (worksheet scan + header detection), and PDF (position-aware bank table extraction plus a text-line fallback). Each parser emits raw rows with `source row/sheet/page`, original date/amount text, and parse warnings. Scanned/image-only PDFs need OCR and are not parsed automatically.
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
- **DB**: PostgreSQL (local via `docker-compose.yml`, or hosted on Neon).
- **File storage**: local disk in development, Cloudinary in deployed environments.
- **Parsing**: `csv-parse`, `exceljs`, `pdf-parse` (pdf.js text extraction and table-aware PDF parsing)

## Project structure

```text
smart-spend/
  backend/
    src/
      index.ts                 # API server/routes
      db.ts                    # PostgreSQL connection + schema initialization
      services.ts              # upload/process/commit orchestration
      parsers/index.ts         # CSV/XLSX/PDF parsers (isolated)
      normalize.ts             # raw -> canonical ledger
      categorization.ts        # rules + learn-from-correction
      reconciliation.ts        # duplicates/transfers/CC bill/refunds
      utils.ts                 # date/amount/hash/mask helpers
      generate-sample-data.ts  # sample dataset generator
    schema.postgres.sql        # PostgreSQL schema
    sample-data/               # generated sample inputs
    uploads/                   # stored original files (runtime)
  frontend/
    src/
      api.js                   # API client
      App.jsx                  # layout/routes
      pages/                   # Dashboard/Upload/Transactions/Review/Rules
  docker-compose.yml           # Postgres (optional, for later)
  docs/                        # API + architecture notes
```

## Quick start: run locally

Use Node.js 20 or newer, npm, and Docker with the Compose plugin. From a terminal, clone the repository and start PostgreSQL:

```bash
git clone https://github.com/Vikash0277/smart-spend.git
cd smart-spend
docker compose up -d
```

In a second terminal, configure and start the backend:

```bash
cd backend
npm ci
cp .env.example .env
npm run dev
```

The checked-in `.env.example` uses the local Docker database settings. For a different database, edit `backend/.env` and set `DATABASE_URL`. Local file storage is the default; uploaded files are written under `backend/uploads`.

In a third terminal, start the frontend:

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Open **http://localhost:5173**. The backend health check is **http://localhost:4000/api/health**. The frontend's default `/api` URL is proxied to the local backend by Vite.

To try the included sample statements, use the files in `backend/sample-data/`, including CSV, XLSX, and duplicate-upload examples.

To generate a fresh set of sample data (optional):

```bash
cd backend
npm run seed:sample
```

The generator creates sample CSV/XLSX files covering mixed formats, date styles, credit-card bill payments, refunds, internal transfers, and duplicate uploads.

### Local setup notes

- Start PostgreSQL before `npm run dev`; the backend initializes its tables at startup.
- Run the backend and frontend in separate terminals and leave both running while using the app.
- To use a hosted Postgres database, replace `DATABASE_URL` in `backend/.env` with its connection string.
- To reprocess an already-uploaded document after changing parser code, use its **Reprocess** action on the Upload page.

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

## Deployment & file storage

- **Database**: set `DATABASE_URL` (or `DATABASE_URL_POOLED`) to your Postgres/Neon connection string. Tables are created automatically on startup.
- **Documents**: deployed servers usually have ephemeral disks, so store uploads in Cloudinary. Set these environment variables on your host:
  ```env
  STORAGE_DRIVER=cloudinary
  CLOUDINARY_CLOUD_NAME=your_cloud_name
  CLOUDINARY_API_KEY=your_api_key
  CLOUDINARY_API_SECRET=your_api_secret
  ```
  (Or use a single `CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME`.)
- The backend uploads each statement to Cloudinary, downloads it to a temp file for parsing, and deletes the temp file afterwards. Deleting a document also removes the Cloudinary asset.
- If Cloudinary credentials are not set, the backend falls back to local disk storage (`UPLOAD_DIR`) for development.

### Render deployment

If you deploy the backend to Render, use these service settings:

- **Root Directory**: `backend`
- **Build Command**: `npm ci --include=dev && npm run build`
- **Start Command**: `npm start`
- **Health Check Path**: `/api/health`

`render.yaml` in the repo root contains the same configuration for Blueprint deploys. Render does **not** install dependencies automatically when a custom build command is set, so `npm ci` must be included in the build command.

Required environment variables: `DATABASE_URL`, `STORAGE_DRIVER=cloudinary`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, and `CORS_ORIGIN` (comma-separated list of allowed frontend origins, for example `https://my-app.vercel.app,https://my-app-git-main.vercel.app`). Exact origins and `*` wildcards are supported; for Vercel preview deployments use `https://my-app-*.vercel.app`.

### Frontend deployment

The frontend defaults to calling the API at `/api` on the same origin. If the backend is on a different domain, set this at build time:

```env
VITE_API_BASE_URL=https://smartspend-backend.onrender.com/api
```

The `/api` suffix is appended automatically if you configure only the backend origin. See `frontend/.env.example`. Vite environment variables are baked into the bundle during the build, so rebuild/redeploy after changing the value.

Typical static host settings:

- **Root Directory**: `frontend`
- **Build Command**: `npm ci && npm run build`
- **Publish Directory**: `dist`
- If using same-origin `/api`, add a rewrite/proxy from `/api/*` to your backend URL.
- `frontend/vercel.json` provides an SPA fallback to `index.html`, so direct links and browser refreshes work on client-side routes. Keep this file in the frontend deployment root.

## Logging

All backend logs are written to stdout/stderr and are visible in the terminal (and in your host's log viewer when deployed). This includes every HTTP request (method, path, status, duration), document upload/processing/commit/delete events, Cloudinary operations, and full error stack traces.

Set `LOG_LEVEL=debug|info|warn|error` to control verbosity (default: `info`).

## Notes / limitations

- PDF parsing is heuristic (text-layer based). Scanned/image PDFs will need OCR; the UI surfaces a warning and you can upload CSV/XLSX exports.
- Categorization is deterministic/rule-based by default (no external AI dependency). An LLM classifier can be added behind the same interface.
- Auth is not included (optional per assignment).
- Currency conversion is not applied; amounts are stored with their currency code.
