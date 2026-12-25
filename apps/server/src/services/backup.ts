import { eq } from 'drizzle-orm';
import { db, pool } from '../db/index.js';
import { syncLogs, vehicles, xiaomiAccounts } from '../db/schema.js';
import { decodeVid } from '../xiaomi/client.js';
import { saveRawRecord, upsertVehicle } from '../sync/engine.js';

export async function exportAccountBackup(accountId: string) {
  const [account] = await db
    .select({
      id: xiaomiAccounts.id,
      displayName: xiaomiAccounts.displayName,
      xiaomiUid: xiaomiAccounts.xiaomiUid,
      status: xiaomiAccounts.status,
      isDemo: xiaomiAccounts.isDemo,
    })
    .from(xiaomiAccounts)
    .where(eq(xiaomiAccounts.id, accountId))
    .limit(1);
  if (!account) throw new Error('账号不存在');

  const vehicleRows = await db
    .select({
      vid: vehicles.vid,
      carName: vehicles.carName,
      carModel: vehicles.carModel,
      carPlate: vehicles.carPlate,
      relationType: vehicles.relationType,
    })
    .from(vehicles)
    .where(eq(vehicles.accountId, accountId));

  const recRes = await pool.query<{
    source: string;
    biz_key: string;
    vid: string;
    occurred_on: string | null;
    raw_json: Record<string, unknown>;
    first_seen: Date;
    updated_at: Date;
  }>(
    `SELECT source, biz_key, vid, occurred_on, raw_json, first_seen, updated_at
     FROM raw_records WHERE account_id = $1 ORDER BY id ASC`,
    [accountId]
  );

  return {
    format: 'xiaomiev-owner-manager/v1',
    compatibleWith: 'xiaomiev-cf',
    exportedAt: new Date().toISOString(),
    account,
    vehicles: vehicleRows,
    records: recRes.rows.map((r) => ({
      source: r.source,
      biz_key: r.biz_key,
      vid: r.vid,
      occurred_on: r.occurred_on,
      raw_json: r.raw_json,
      first_seen: r.first_seen,
      updated_at: r.updated_at,
    })),
  };
}

export async function importAccountBackup(
  accountId: string,
  payload: { records?: Array<Record<string, unknown>> }
): Promise<{ imported: number; vehiclesDetected: number }> {
  const records = Array.isArray(payload?.records) ? payload.records : [];
  if (!records.length) throw new Error('备份文件中未包含有效的 records 数组');

  const now = new Date();
  let imported = 0;
  let vehiclesDetected = 0;
  let fallbackVid = '';

  // 先扫描车辆信息，兼容 xiaomiev-cf 导出的字符串 raw_json
  for (const r of records) {
    if (r.source === 'getUserCarListV3') {
      const rawObj =
        typeof r.raw_json === 'string'
          ? (JSON.parse(r.raw_json) as Record<string, unknown>)
          : ((r.raw_json || {}) as Record<string, unknown>);
      const vid = await upsertVehicle(accountId, rawObj, 'own');
      if (vid) {
        if (!fallbackVid) fallbackVid = vid;
        vehiclesDetected++;
      }
    } else if (!fallbackVid && r.vid) {
      fallbackVid = String(r.vid);
    }
  }

  for (const r of records) {
    const source = String(r.source || '').trim();
    if (!source) continue;
    const rawObj =
      typeof r.raw_json === 'string'
        ? (JSON.parse(r.raw_json) as Record<string, unknown>)
        : ((r.raw_json || {}) as Record<string, unknown>);
    const vid = String(r.vid || (source === 'getUserCarListV3' ? decodeVid(rawObj) : '') || fallbackVid);
    const bizKey = r.biz_key ? String(r.biz_key) : undefined;
    const occurredOn = r.occurred_on != null ? String(r.occurred_on) : undefined;
    await saveRawRecord(accountId, vid, source, rawObj, bizKey, occurredOn);
    imported++;
  }

  await db.insert(syncLogs).values({
    accountId,
    triggerType: 'import',
    status: 'success',
    phase: 'done',
    recordsSynced: imported,
    message: `导入备份成功，共写入 ${imported} 条原始记录`,
    startedAt: now,
    finishedAt: new Date(),
  });

  return { imported, vehiclesDetected };
}
