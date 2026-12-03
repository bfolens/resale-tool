import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

// SQLite for a single-user local install. The repository layer (repo.ts) is the
// only code that writes SQL, so moving to Postgres for hosting is contained.

export function dataDir(): string {
  const dir = path.resolve(process.env.DATA_DIR || "./data");
  fs.mkdirSync(path.join(dir, "photos"), { recursive: true });
  return dir;
}

const MIGRATIONS: string[] = [
  `
  CREATE TABLE items (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    brand TEXT, model TEXT, category TEXT,
    attributes TEXT NOT NULL DEFAULT '{}',
    condition TEXT, condition_notes TEXT, label_text TEXT,
    confidence REAL,
    notes TEXT NOT NULL DEFAULT '',
    user_edited TEXT NOT NULL DEFAULT '[]',
    price REAL, price_low REAL, price_high REAL,
    show_original_price INTEGER NOT NULL DEFAULT 0,
    master TEXT,
    purchase_candidates TEXT,
    approved_at TEXT,
    approved_platforms TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE photos (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    is_cover INTEGER NOT NULL DEFAULT 0,
    original_file TEXT NOT NULL,
    clean_file TEXT NOT NULL,
    width INTEGER NOT NULL, height INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE purchases (
    item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    retailer TEXT, order_date TEXT, price_paid REAL, tax REAL, order_number TEXT,
    evidence_link TEXT, serial TEXT, warranty_end TEXT,
    confirmed_at TEXT NOT NULL
  );
  CREATE TABLE comps (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    title TEXT NOT NULL, price REAL NOT NULL, sold INTEGER NOT NULL,
    date TEXT, url TEXT, condition TEXT,
    included INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );
  CREATE TABLE listings (
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    overrides TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'draft',
    approved_at TEXT, listing_url TEXT, platform_listing_id TEXT,
    PRIMARY KEY (item_id, platform)
  );
  CREATE TABLE post_jobs (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    step_reached TEXT, result TEXT, error TEXT,
    started_at TEXT NOT NULL, finished_at TEXT
  );
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id TEXT,
    action TEXT NOT NULL,
    detail TEXT,
    at TEXT NOT NULL
  );
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE INDEX photos_item ON photos(item_id, position);
  CREATE INDEX comps_item ON comps(item_id);
  CREATE INDEX audit_item ON audit_log(item_id, at);
  `,
  // M2: post job lifecycle and per-step log.
  `
  ALTER TABLE post_jobs ADD COLUMN status TEXT NOT NULL DEFAULT 'pending';
  ALTER TABLE post_jobs ADD COLUMN steps TEXT NOT NULL DEFAULT '[]';
  CREATE INDEX post_jobs_item ON post_jobs(item_id, started_at);
  `,
  // Automatic proposal: search queries from identification, progress state.
  `
  ALTER TABLE items ADD COLUMN search_queries TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE items ADD COLUMN autopilot TEXT;
  `,
  // New-price reference and model age for the price estimate.
  `
  ALTER TABLE comps ADD COLUMN kind TEXT NOT NULL DEFAULT 'used';
  ALTER TABLE items ADD COLUMN release_year INTEGER;
  `,
];

let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (db) return db;
  const file = process.env.DB_FILE || path.join(dataDir(), "resale.db");
  db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  const version = db.pragma("user_version", { simple: true }) as number;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db!.exec(MIGRATIONS[v]);
      db!.pragma(`user_version = ${v + 1}`);
    })();
  }
  return db;
}

/** Test helper: point at a fresh database. */
export function resetDbForTests(file = ":memory:") {
  db?.close();
  db = null;
  process.env.DB_FILE = file;
}
