import {
  pgTable,
  serial,
  bigserial,
  text,
  boolean,
  integer,
  doublePrecision,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('viewer'), // 'admin' | 'viewer'
  isActive: boolean('is_active').notNull().default(true),
  tokenVersion: integer('token_version').notNull().default(1),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const xiaomiAccounts = pgTable('xiaomi_accounts', {
  id: text('id').primaryKey(), // UUID
  displayName: text('display_name').notNull(),
  xiaomiUid: text('xiaomi_uid'),
  cUserId: text('c_user_id'),
  deviceId: text('device_id'),
  authCipher: text('auth_cipher'), // AES-256-GCM encrypted JSON, null when archived or demo
  status: text('status').notNull().default('active'), // 'active' | 'expired' | 'archived' | 'demo'
  isDemo: boolean('is_demo').notNull().default(false),
  syncEnabled: boolean('sync_enabled').notNull().default(true),
  statusPollMinutes: integer('status_poll_minutes').notNull().default(10),
  fullSyncMinutes: integer('full_sync_minutes').notNull().default(60),
  syncCursor: jsonb('sync_cursor').$type<Record<string, unknown>>().notNull().default({}),
  lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
  lastSyncOkAt: timestamp('last_sync_ok_at', { withTimezone: true }),
  lastStatusPollAt: timestamp('last_status_poll_at', { withTimezone: true }),
  lastError: text('last_error'),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userAccountPermissions = pgTable(
  'user_account_permissions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => xiaomiAccounts.id, { onDelete: 'cascade' }),
    accessLevel: text('access_level').notNull().default('read'), // 'read' | 'manage'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uap_user_account_uidx').on(t.userId, t.accountId)]
);

export const vehicles = pgTable(
  'vehicles',
  {
    id: text('id').primaryKey(), // `${accountId}:${vid}`
    accountId: text('account_id')
      .notNull()
      .references(() => xiaomiAccounts.id, { onDelete: 'cascade' }),
    vid: text('vid').notNull(),
    carName: text('car_name').notNull().default(''),
    carModel: text('car_model').notNull().default(''),
    carPlate: text('car_plate').notNull().default(''),
    vin: text('vin').notNull().default(''),
    relationType: text('relation_type').notNull().default('own'), // 'own' | 'authorized'
    syncEnabled: boolean('sync_enabled').notNull().default(true),
    rawJson: jsonb('raw_json').$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('vehicles_account_vid_uidx').on(t.accountId, t.vid)]
);

export const rawRecords = pgTable(
  'raw_records',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => xiaomiAccounts.id, { onDelete: 'cascade' }),
    vid: text('vid').notNull().default(''),
    source: text('source').notNull(),
    bizKey: text('biz_key').notNull(),
    occurredOn: text('occurred_on'),
    rawJson: jsonb('raw_json').$type<Record<string, unknown>>().notNull(),
    firstSeen: timestamp('first_seen', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('raw_records_uniq').on(t.accountId, t.vid, t.source, t.bizKey),
    index('raw_records_lookup_idx').on(t.accountId, t.vid, t.source, t.occurredOn),
  ]
);

export const vehicleStatusSnapshots = pgTable(
  'vehicle_status_snapshots',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => xiaomiAccounts.id, { onDelete: 'cascade' }),
    vid: text('vid').notNull(),
    batteryLevel: doublePrecision('battery_level'),
    remainingRange: doublePrecision('remaining_range'),
    totalMileage: doublePrecision('total_mileage'),
    speed: doublePrecision('speed'),
    inTemp: doublePrecision('in_temp'),
    targetTemp: doublePrecision('target_temp'),
    gear: integer('gear'),
    acOn: integer('ac_on'),
    lockState: integer('lock_state'),
    vehicleState: text('vehicle_state').notNull().default('parked'), // 'parked' | 'driving' | 'charging'
    tireKpa: jsonb('tire_kpa').$type<{
      fl: number | null;
      fr: number | null;
      rl: number | null;
      rr: number | null;
    }>(),
    alerts: jsonb('alerts').$type<Array<{ type: string; title: string; detail: string }>>().default([]),
    rawJson: jsonb('raw_json').$type<Record<string, unknown>>().notNull(),
    sampledAt: timestamp('sampled_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('status_snap_lookup_idx').on(t.accountId, t.vid, t.sampledAt)]
);

export const chargingTariffs = pgTable('charging_tariffs', {
  id: serial('id').primaryKey(),
  accountId: text('account_id')
    .notNull()
    .references(() => xiaomiAccounts.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  mode: text('mode').notNull().default('fixed'), // 'fixed' | 'tou'
  fixedPrice: doublePrecision('fixed_price').notNull().default(0.6),
  dcFixedPrice: doublePrecision('dc_fixed_price').notNull().default(1.35),
  touRules: jsonb('tou_rules')
    .$type<Array<{ label: string; startHour: number; endHour: number; price: number }>>()
    .notNull()
    .default([]),
  isDefault: boolean('is_default').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const syncLogs = pgTable(
  'sync_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => xiaomiAccounts.id, { onDelete: 'cascade' }),
    triggerType: text('trigger_type').notNull(), // 'manual' | 'cron' | 'status_poll' | 'import' | 'demo'
    status: text('status').notNull(), // 'running' | 'success' | 'error'
    phase: text('phase'),
    recordsSynced: integer('records_synced').notNull().default(0),
    message: text('message'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('sync_logs_account_idx').on(t.accountId, t.startedAt)]
);

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
