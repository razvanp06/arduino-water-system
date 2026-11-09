import { Pool } from 'pg';
import { attachDatabasePool } from '@vercel/functions';

// Database schema. It is created automatically on the first request,
// so no manual migration step is needed after connecting Neon.
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS settings (
  id            INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  dry_threshold INT NOT NULL DEFAULT 100 CHECK (dry_threshold BETWEEN 1 AND 1023),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS readings (
  id         BIGSERIAL PRIMARY KEY,
  value      INT NOT NULL CHECK (value BETWEEN 0 AND 1023),
  threshold  INT NOT NULL,
  watering   BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS readings_created_at_idx ON readings (created_at DESC);

CREATE TABLE IF NOT EXISTS events (
  id         BIGSERIAL PRIMARY KEY,
  kind       TEXT NOT NULL,
  detail     TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_created_at_idx ON events (created_at DESC);
`;

let pool = null;
let schemaReady = null;

function getPool() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is not set. Connect a Neon database in Vercel (Storage tab) or set it in .env.local.');
    }
    pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000 });
    attachDatabasePool(pool);
  }
  return pool;
}

export async function getDb() {
  const p = getPool();
  if (!schemaReady) {
    schemaReady = p.query(SCHEMA_SQL).catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  await schemaReady;
  return p;
}

export function isAuthorized(request, envName) {
  const expected = process.env[envName];
  if (!expected) return false;
  const header = request.headers.get('authorization') || '';
  return header === `Bearer ${expected}`;
}
