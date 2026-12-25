import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { config } from '../config.js';
import * as schema from './schema.js';

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 15,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

export const db = drizzle(pool, { schema });

export async function waitForDatabase(maxAttempts = 20, delayMs = 1500): Promise<void> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      console.log(`[db] 等待 PostgreSQL 就绪 (${attempt}/${maxAttempts})...`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

export async function ensureSchema(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      token_version INTEGER NOT NULL DEFAULT 1,
      last_login_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS xiaomi_accounts (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      xiaomi_uid TEXT,
      c_user_id TEXT,
      device_id TEXT,
      auth_cipher TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      is_demo BOOLEAN NOT NULL DEFAULT FALSE,
      sync_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      status_poll_minutes INTEGER NOT NULL DEFAULT 10,
      full_sync_minutes INTEGER NOT NULL DEFAULT 60,
      sync_cursor JSONB NOT NULL DEFAULT '{}'::jsonb,
      last_sync_at TIMESTAMPTZ,
      last_sync_ok_at TIMESTAMPTZ,
      last_status_poll_at TIMESTAMPTZ,
      last_error TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS user_account_permissions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      account_id TEXT NOT NULL REFERENCES xiaomi_accounts(id) ON DELETE CASCADE,
      access_level TEXT NOT NULL DEFAULT 'read',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, account_id)
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES xiaomi_accounts(id) ON DELETE CASCADE,
      vid TEXT NOT NULL,
      car_name TEXT NOT NULL DEFAULT '',
      car_model TEXT NOT NULL DEFAULT '',
      car_plate TEXT NOT NULL DEFAULT '',
      vin TEXT NOT NULL DEFAULT '',
      relation_type TEXT NOT NULL DEFAULT 'own',
      sync_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      raw_json JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (account_id, vid)
    );

    CREATE TABLE IF NOT EXISTS raw_records (
      id BIGSERIAL PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES xiaomi_accounts(id) ON DELETE CASCADE,
      vid TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL,
      biz_key TEXT NOT NULL,
      occurred_on TEXT,
      raw_json JSONB NOT NULL,
      first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (account_id, vid, source, biz_key)
    );
    CREATE INDEX IF NOT EXISTS raw_records_lookup_idx
      ON raw_records (account_id, vid, source, occurred_on DESC);

    CREATE TABLE IF NOT EXISTS vehicle_status_snapshots (
      id BIGSERIAL PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES xiaomi_accounts(id) ON DELETE CASCADE,
      vid TEXT NOT NULL,
      battery_level DOUBLE PRECISION,
      remaining_range DOUBLE PRECISION,
      total_mileage DOUBLE PRECISION,
      speed DOUBLE PRECISION,
      in_temp DOUBLE PRECISION,
      target_temp DOUBLE PRECISION,
      gear INTEGER,
      ac_on INTEGER,
      lock_state INTEGER,
      vehicle_state TEXT NOT NULL DEFAULT 'parked',
      tire_kpa JSONB,
      alerts JSONB NOT NULL DEFAULT '[]'::jsonb,
      raw_json JSONB NOT NULL,
      sampled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS status_snap_lookup_idx
      ON vehicle_status_snapshots (account_id, vid, sampled_at DESC);

    CREATE TABLE IF NOT EXISTS charging_tariffs (
      id SERIAL PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES xiaomi_accounts(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'fixed',
      fixed_price DOUBLE PRECISION NOT NULL DEFAULT 0.6,
      dc_fixed_price DOUBLE PRECISION NOT NULL DEFAULT 1.35,
      tou_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
      is_default BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id BIGSERIAL PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES xiaomi_accounts(id) ON DELETE CASCADE,
      trigger_type TEXT NOT NULL,
      status TEXT NOT NULL,
      phase TEXT,
      records_synced INTEGER NOT NULL DEFAULT 0,
      message TEXT,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS sync_logs_account_idx
      ON sync_logs (account_id, started_at DESC);

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}
