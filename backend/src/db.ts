import { Pool, PoolClient, types } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

// Parse NUMERIC/DECIMAL as number, DATE/TIMESTAMP as ISO strings for compatibility with existing code.
types.setTypeParser(1700, (v) => parseFloat(v)); // numeric
types.setTypeParser(1082, (v) => v); // date -> keep YYYY-MM-DD string
types.setTypeParser(1114, (v) => new Date(v + 'Z').toISOString()); // timestamp
types.setTypeParser(1184, (v) => new Date(v).toISOString()); // timestamptz

const connectionString = process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL or DATABASE_URL_POOLED must be set');
}

function isLocalDatabase(url: string) {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

export const pool = new Pool({
  connectionString,
  // Managed Postgres (Neon) uses a valid cert chain; local Docker Postgres has no TLS.
  ssl: isLocalDatabase(connectionString) ? false : { rejectUnauthorized: true },
});

type Row = Record<string, any>;

function compile(sql: string, params: any[]) {
  // Support sqlite-style named params (@name) when a single object arg is passed.
  if (params.length === 1 && params[0] && typeof params[0] === 'object' && !Array.isArray(params[0]) && /@\w+/.test(sql)) {
    const obj = params[0] as Record<string, any>;
    const values: any[] = [];
    const text = sql.replace(/@(\w+)/g, (_m, name) => {
      values.push(obj[name] ?? null);
      return `$${values.length}`;
    });
    return { text, values };
  }
  // Positional ? placeholders
  let i = 0;
  const text = sql.replace(/\?/g, () => `$${++i}`);
  return { text, values: params };
}

function wrap(client: Pool | PoolClient) {
  return {
    prepare(sql: string) {
      return {
        async get<T = Row>(...params: any[]): Promise<T | undefined> {
          const { text, values } = compile(sql, params);
          const res = await client.query(text, values);
          return (res.rows[0] as T) ?? undefined;
        },
        async all<T = Row>(...params: any[]): Promise<T[]> {
          const { text, values } = compile(sql, params);
          const res = await client.query(text, values);
          return res.rows as T[];
        },
        async run(...params: any[]): Promise<{ changes: number; rowCount: number }> {
          const { text, values } = compile(sql, params);
          const res = await client.query(text, values);
          return { changes: res.rowCount ?? 0, rowCount: res.rowCount ?? 0 };
        },
      };
    },
    async exec(sql: string): Promise<void> {
      await client.query(sql);
    },
  };
}

const base = wrap(pool);

export const db = {
  ...base,
  async transaction<T>(fn: (tx: ReturnType<typeof wrap>) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tx = wrap(client);
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  },
  async close() {
    await pool.end();
  },
};

export async function initDb() {
  await db.exec(`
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
      raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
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

    CREATE TABLE IF NOT EXISTS processing_jobs (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- Storage migration for databases created before Cloudinary support.
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'local';
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS storage_key TEXT;

    -- Explanation shown in the review queue for low-confidence categorizations.
    ALTER TABLE transactions ADD COLUMN IF NOT EXISTS categorization_reason TEXT;
  `);
}

export function nowIso() {
  return new Date().toISOString();
}
