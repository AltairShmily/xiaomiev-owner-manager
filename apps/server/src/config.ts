import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AppConfig {
  port: number;
  host: string;
  databaseUrl: string;
  appSecret: string;
  dataDir: string;
  adminUsername: string;
  adminPassword: string;
  cookieSecure: boolean;
  trustProxy: boolean;
  amapKey: string;
  amapSecurityCode: string;
  enableDemoOnBoot: boolean;
  webDistDir: string;
}

function resolveSecret(dataDir: string): string {
  const envSecret = (process.env.APP_SECRET || '').trim();
  if (envSecret && envSecret.length >= 16) return envSecret;

  fs.mkdirSync(dataDir, { recursive: true });
  const secretFile = path.join(dataDir, '.app_secret');
  if (fs.existsSync(secretFile)) {
    const saved = fs.readFileSync(secretFile, 'utf8').trim();
    if (saved.length >= 16) return saved;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

function resolveDatabaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const host = process.env.PGHOST || 'localhost';
  const port = process.env.PGPORT || '5432';
  const user = encodeURIComponent(process.env.PGUSER || 'postgres');
  const password = encodeURIComponent(process.env.PGPASSWORD || 'postgres');
  const db = encodeURIComponent(process.env.PGDATABASE || 'xiaomiev_owner');
  return `postgresql://${user}:${password}@${host}:${port}/${db}`;
}

export function loadConfig(): AppConfig {
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
  const defaultWebDist = path.resolve(import.meta.dirname, '../../web/dist');
  return {
    port: Number(process.env.PORT || 18080),
    host: process.env.HOST || '0.0.0.0',
    databaseUrl: resolveDatabaseUrl(),
    appSecret: resolveSecret(dataDir),
    dataDir,
    adminUsername: (process.env.ADMIN_USERNAME || 'admin').trim(),
    adminPassword: process.env.ADMIN_PASSWORD || 'admin123',
    cookieSecure: process.env.COOKIE_SECURE === 'true' || process.env.COOKIE_SECURE === '1',
    trustProxy: process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1',
    amapKey: (process.env.AMAP_KEY || '').trim(),
    amapSecurityCode: (process.env.AMAP_SECURITY_CODE || '').trim(),
    enableDemoOnBoot: process.env.ENABLE_DEMO_SEED === 'true' || process.env.ENABLE_DEMO_SEED === '1',
    webDistDir: path.resolve(process.env.WEB_DIST_DIR || defaultWebDist),
  };
}

export const config = loadConfig();
