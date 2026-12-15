import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

export type AppDb = BetterSQLite3Database<typeof schema>;

const DDL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sales_reps (
  staff_id TEXT PRIMARY KEY,
  work_email TEXT NOT NULL UNIQUE,
  payroll_name TEXT NOT NULL,
  aliases_json TEXT NOT NULL,
  hubspot_owner_id TEXT NOT NULL UNIQUE,
  xero_employee_id TEXT NOT NULL UNIQUE,
  slack_user_id TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS rep_targets (
  target_id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES sales_reps(staff_id),
  team TEXT NOT NULL,
  monthly_target_cents INTEGER NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS deals (
  deal_id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL,
  owner_staff_id TEXT NOT NULL REFERENCES sales_reps(staff_id),
  co_owner_staff_id TEXT REFERENCES sales_reps(staff_id),
  owner_split_pct INTEGER NOT NULL DEFAULT 50,
  split_confirmed INTEGER NOT NULL DEFAULT 0,
  split_note TEXT,
  close_date TEXT NOT NULL,
  value_cents INTEGER NOT NULL,
  stage TEXT NOT NULL,
  cancelled_date TEXT,
  clawback_rate_override REAL,
  is_excluded INTEGER NOT NULL DEFAULT 0,
  exclusion_reason TEXT
);

CREATE TABLE IF NOT EXISTS invoices (
  invoice_id TEXT PRIMARY KEY,
  xero_invoice_id TEXT NOT NULL UNIQUE,
  deal_id TEXT NOT NULL REFERENCES deals(deal_id),
  status TEXT NOT NULL,
  total_amount_cents INTEGER NOT NULL,
  amount_paid_cents INTEGER NOT NULL,
  amount_due_cents INTEGER NOT NULL,
  fully_paid_date TEXT
);

CREATE TABLE IF NOT EXISTS payout_runs (
  run_id TEXT PRIMARY KEY,
  period_month TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  status TEXT NOT NULL,
  mark_feedback TEXT,
  approved_by_mark TEXT,
  approved_by_karen TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS commission_calc_log (
  log_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES payout_runs(run_id),
  staff_id TEXT NOT NULL REFERENCES sales_reps(staff_id),
  deal_id TEXT NOT NULL REFERENCES deals(deal_id),
  outcome TEXT NOT NULL,
  split_pct_applied INTEGER NOT NULL,
  credited_value_cents INTEGER NOT NULL,
  applied_rate REAL NOT NULL,
  commission_amount_cents INTEGER NOT NULL,
  rule_reason TEXT NOT NULL,
  calc_snapshot_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS run_exceptions (
  exception_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES payout_runs(run_id),
  severity TEXT NOT NULL,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  deal_id TEXT,
  source_row_ref TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  raw_payload_json TEXT NOT NULL,
  resolution_action TEXT,
  resolution_note TEXT,
  sync_back_to_source INTEGER NOT NULL DEFAULT 0,
  resolved_at TEXT
);
`;

export function createDb(dbPath: string): {
  db: AppDb;
  sqlite: Database.Database;
} {
  if (dbPath !== ":memory:") {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }
  const sqlite = new Database(dbPath);
  sqlite.exec(DDL);
  const db = drizzle(sqlite, { schema });
  return { db, sqlite };
}

let cachedDb: AppDb | null = null;

export function getDb(): AppDb {
  if (!cachedDb) {
    const dbPath =
      process.env.BRIGHTLINE_DB_PATH ??
      path.join(process.cwd(), "data", "brightline.db");
    cachedDb = createDb(dbPath).db;
  }
  return cachedDb;
}
