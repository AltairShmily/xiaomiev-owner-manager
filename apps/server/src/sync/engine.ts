import { and, desc, eq, sql } from 'drizzle-orm';
import { db, pool } from '../db/index.js';
import {
  rawRecords,
  syncLogs,
  vehicles,
  vehicleStatusSnapshots,
  xiaomiAccounts,
} from '../db/schema.js';
import { config } from '../config.js';
import { decryptJson, encryptJson } from '../crypto.js';
import {
  parseRefreshResults,
  TRIP_DETAIL_RETENTION_DAYS,
} from '../xiaomi/constants.js';
import {
  decodeVid,
  extractRecordMeta,
  refreshAuth,
  xiaomiApi,
  XiaomiAuthExpiredError,
  type XiaomiAuthPayload,
} from '../xiaomi/client.js';

export interface SyncCursor {
  phase: string;
  vid?: string;
  emptyDays?: string[];
  progress?: { current: number; total: number; label: string };
}

const runningAccounts = new Set<string>();

export function isAccountSyncing(accountId: string): boolean {
  return runningAccounts.has(accountId);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pad2 = (n: number | string) => String(n).padStart(2, '0');

function cstDay(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000 + 8 * 3600000);
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}`;
}

function recentDays(count = 7): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(cstDay(-i));
  return out;
}

function expandTripMonths(list: unknown): string[] {
  const out: string[] = [];
  for (const y of Array.isArray(list) ? list : []) {
    if (!y || typeof y !== 'object') continue;
    const yr = (y as { year?: string; months?: string[] }).year;
    const ms = (y as { months?: string[] }).months;
    if (!yr) continue;
    for (const m of Array.isArray(ms) ? ms : []) {
      out.push(`${yr}${pad2(m)}`);
    }
  }
  return [...new Set(out)].sort();
}

function expandChargeMonths(d: {
  beginYear?: number;
  endYear?: number;
  beginMonth?: number;
  endMonth?: number;
} | null | undefined): string[] {
  if (!d?.beginYear || !d?.endYear) return [];
  const begin = Number(d.beginYear) * 12 + Number(d.beginMonth || 1);
  const end = Number(d.endYear) * 12 + Number(d.endMonth || 12);
  const out: string[] = [];
  for (let v = Math.min(begin, end); v <= Math.max(begin, end); v++) {
    const y = Math.floor((v - 1) / 12);
    const m = ((v - 1) % 12) + 1;
    out.push(`${y}${pad2(m)}`);
  }
  return out.reverse();
}

export async function saveRawRecord(
  accountId: string,
  vid: string,
  source: string,
  obj: Record<string, unknown>,
  overrideBizKey?: string,
  overrideOccurredOn?: string | null
): Promise<string> {
  const meta = extractRecordMeta(source, obj, vid);
  const bizKey = overrideBizKey || meta.bizKey;
  const occurredOn = overrideOccurredOn !== undefined ? overrideOccurredOn : meta.occurredOn;

  await db
    .insert(rawRecords)
    .values({
      accountId,
      vid,
      source,
      bizKey,
      occurredOn,
      rawJson: obj,
      firstSeen: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [rawRecords.accountId, rawRecords.vid, rawRecords.source, rawRecords.bizKey],
      set: {
        rawJson: obj,
        occurredOn: sql`COALESCE(EXCLUDED.occurred_on, ${rawRecords.occurredOn})`,
        updatedAt: new Date(),
      },
    });
  return bizKey;
}

export async function recordExists(
  accountId: string,
  vid: string,
  source: string,
  bizKey: string
): Promise<boolean> {
  const [row] = await db
    .select({ id: rawRecords.id })
    .from(rawRecords)
    .where(
      and(
        eq(rawRecords.accountId, accountId),
        eq(rawRecords.vid, vid),
        eq(rawRecords.source, source),
        eq(rawRecords.bizKey, bizKey)
      )
    )
    .limit(1);
  return !!row;
}

export async function upsertVehicle(
  accountId: string,
  car: Record<string, unknown>,
  relationType: 'own' | 'authorized' = 'own'
): Promise<string> {
  const vid = decodeVid(car);
  if (!vid) return '';
  const id = `${accountId}:${vid}`;
  await db
    .insert(vehicles)
    .values({
      id,
      accountId,
      vid,
      carName: String(car.carName || car.carModel || '小米汽车'),
      carModel: String(car.carModel || ''),
      carPlate: String(car.carPlate || ''),
      vin: String(car.vin || ''),
      relationType,
      syncEnabled: true,
      rawJson: car,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [vehicles.accountId, vehicles.vid],
      set: {
        carName: String(car.carName || car.carModel || '小米汽车'),
        carModel: String(car.carModel || ''),
        carPlate: String(car.carPlate || ''),
        vin: String(car.vin || ''),
        relationType,
        rawJson: car,
        updatedAt: new Date(),
      },
    });
  return vid;
}

async function resolveValidAuth(accountId: string, tryRefresh = true): Promise<XiaomiAuthPayload> {
  const [acct] = await db
    .select()
    .from(xiaomiAccounts)
    .where(eq(xiaomiAccounts.id, accountId))
    .limit(1);

  if (!acct) throw new Error('小米账号不存在');
  if (acct.isDemo) throw new Error('演示账号无需连接小米服务器同步');
  if (acct.status === 'archived' || !acct.authCipher) {
    throw new Error('该账号已归档或未绑定有效凭据');
  }

  let auth = decryptJson<XiaomiAuthPayload>(acct.authCipher, config.appSecret);
  if (tryRefresh && auth.passToken) {
    try {
      auth = await refreshAuth(auth);
      await db
        .update(xiaomiAccounts)
        .set({
          authCipher: encryptJson(auth, config.appSecret),
          updatedAt: new Date(),
        })
        .where(eq(xiaomiAccounts.id, accountId));
    } catch {
      // passToken 可能被手机端顶掉，但 serviceToken 仍有效；保留现有凭据继续尝试业务接口
    }
  }
  return auth;
}

export async function recordStatusSnapshot(
  accountId: string,
  vid: string,
  raw: Record<string, unknown>,
  sampledAt = new Date()
): Promise<boolean> {
  const parsed = parseRefreshResults(raw);
  const [prev] = await db
    .select()
    .from(vehicleStatusSnapshots)
    .where(
      and(
        eq(vehicleStatusSnapshots.accountId, accountId),
        eq(vehicleStatusSnapshots.vid, vid)
      )
    )
    .orderBy(desc(vehicleStatusSnapshots.sampledAt))
    .limit(1);

  let vehicleState: 'parked' | 'driving' | 'charging' = 'parked';
  if ((parsed.speed ?? 0) > 1 || (parsed.gear != null && parsed.gear > 0)) {
    vehicleState = 'driving';
  } else if (
    prev &&
    parsed.batteryLevel != null &&
    prev.batteryLevel != null &&
    parsed.batteryLevel > prev.batteryLevel &&
    Math.abs((parsed.totalMileage ?? 0) - (prev.totalMileage ?? 0)) < 0.2
  ) {
    vehicleState = 'charging';
  }

  const unchanged =
    prev &&
    prev.batteryLevel === parsed.batteryLevel &&
    prev.remainingRange === parsed.remainingRange &&
    prev.totalMileage === parsed.totalMileage &&
    prev.speed === parsed.speed &&
    prev.inTemp === parsed.inTemp &&
    prev.gear === parsed.gear &&
    prev.acOn === parsed.acOn &&
    prev.lockState === parsed.lock &&
    sampledAt.getTime() - prev.sampledAt.getTime() < 30 * 60 * 1000;

  if (unchanged) return false;

  await db.insert(vehicleStatusSnapshots).values({
    accountId,
    vid,
    batteryLevel: parsed.batteryLevel,
    remainingRange: parsed.remainingRange,
    totalMileage: parsed.totalMileage,
    speed: parsed.speed,
    inTemp: parsed.inTemp,
    targetTemp: parsed.targetTemp,
    gear: parsed.gear,
    acOn: parsed.acOn,
    lockState: parsed.lock,
    vehicleState,
    tireKpa: parsed.tireKpa,
    alerts: parsed.alerts,
    rawJson: raw,
    sampledAt,
  });
  return true;
}

export async function pollAccountStatus(accountId: string): Promise<{ snapshots: number }> {
  if (runningAccounts.has(accountId)) return { snapshots: 0 };
  runningAccounts.add(accountId);
  try {
    const auth = await resolveValidAuth(accountId, false);
    const carRows = await db
      .select()
      .from(vehicles)
      .where(and(eq(vehicles.accountId, accountId), eq(vehicles.syncEnabled, true)));

    let snapshots = 0;
    for (const car of carRows) {
      const resp = await xiaomiApi.getRefreshResults(auth, car.vid);
      if (resp?.data) {
        await saveRawRecord(accountId, car.vid, 'refreshResults', resp.data, 'latest');
        const inserted = await recordStatusSnapshot(accountId, car.vid, resp.data);
        if (inserted) snapshots++;
      }
      await sleep(300);
      try {
        const spot = await xiaomiApi.getParkingSpot(auth, car.vid);
        if (spot?.data) {
          await saveRawRecord(accountId, car.vid, 'parking-spot', spot.data, 'parking');
        }
      } catch {
        // 停车位非核心接口
      }
      await sleep(300);
    }

    await db
      .update(xiaomiAccounts)
      .set({ lastStatusPollAt: new Date(), lastError: null, updatedAt: new Date() })
      .where(eq(xiaomiAccounts.id, accountId));
    return { snapshots };
  } catch (err) {
    if (err instanceof XiaomiAuthExpiredError) {
      await db
        .update(xiaomiAccounts)
        .set({ status: 'expired', lastError: err.message, updatedAt: new Date() })
        .where(eq(xiaomiAccounts.id, accountId));
    }
    throw err;
  } finally {
    runningAccounts.delete(accountId);
  }
}

export async function syncAccount(
  accountId: string,
  triggerType: 'manual' | 'cron' = 'manual'
): Promise<{ recordsSynced: number; phase: string }> {
  if (runningAccounts.has(accountId)) {
    throw new Error('该账号当前正在同步中，请稍候');
  }
  runningAccounts.add(accountId);

  const [logRow] = await db
    .insert(syncLogs)
    .values({
      accountId,
      triggerType,
      status: 'running',
      phase: 'cars',
      recordsSynced: 0,
      message: '开始同步',
      startedAt: new Date(),
    })
    .returning({ id: syncLogs.id });

  const [acct] = await db
    .select()
    .from(xiaomiAccounts)
    .where(eq(xiaomiAccounts.id, accountId))
    .limit(1);

  const prevCursor = (acct?.syncCursor || {}) as unknown as Partial<SyncCursor>;
  const emptyDays = new Set<string>(Array.isArray(prevCursor.emptyDays) ? prevCursor.emptyDays : []);
  let recordsSynced = 0;

  const updateCursor = async (phase: string, label: string, current = 0, total = 0, vid?: string) => {
    const cursor: SyncCursor = {
      phase,
      vid,
      emptyDays: [...emptyDays],
      progress: { current, total, label },
    };
    await db
      .update(xiaomiAccounts)
      .set({ syncCursor: cursor as unknown as Record<string, unknown>, updatedAt: new Date() })
      .where(eq(xiaomiAccounts.id, accountId));
  };

  try {
    const auth = await resolveValidAuth(accountId, true);

    // Phase 1: 车辆列表
    await updateCursor('cars', '获取车辆列表');
    const carsResp = await xiaomiApi.getCarList(auth);
    const ownCars = carsResp?.data?.ownCarList || [];
    const authCars = carsResp?.data?.authorizedCarList || [];

    const vids: string[] = [];
    for (const c of ownCars) {
      const vid = await upsertVehicle(accountId, c, 'own');
      if (vid) {
        await saveRawRecord(accountId, vid, 'getUserCarListV3', c, vid);
        vids.push(vid);
        recordsSynced++;
      }
    }
    for (const c of authCars) {
      const vid = await upsertVehicle(accountId, c, 'authorized');
      if (vid) {
        await saveRawRecord(accountId, vid, 'getUserCarListV3', c, vid);
        if (!vids.includes(vid)) vids.push(vid);
        recordsSynced++;
      }
    }

    if (vids.length === 0) {
      throw new Error('该小米账号下未找到可用车辆');
    }

    // 仅同步已启用同步的车辆
    const enabledVehicles = await db
      .select({ vid: vehicles.vid })
      .from(vehicles)
      .where(and(eq(vehicles.accountId, accountId), eq(vehicles.syncEnabled, true)));
    const targetVids = enabledVehicles.map((v) => v.vid);

    for (const vid of targetVids) {
      await sleep(350);

      // Phase 2: 有数据的月份目录
      await updateCursor('months', '检查月份目录', 0, 0, vid);
      const monthsResp = await xiaomiApi.getTripMonths(auth, vid);
      if (monthsResp?.data) {
        await saveRawRecord(accountId, vid, 'queryTripMonths', monthsResp.data as Record<string, unknown>, 'catalog');
      }
      const months = expandTripMonths(monthsResp?.data?.list);

      // Phase 3: 逐月补拉月度统计
      for (let i = 0; i < months.length; i++) {
        const ym = months[i];
        if (await recordExists(accountId, vid, 'queryMonthStats', ym)) continue;
        await updateCursor('month_stats', `同步月度统计 ${ym}`, i + 1, months.length, vid);
        await sleep(350);
        const msResp = await xiaomiApi.getMonthStats(auth, vid, ym);
        if (msResp?.data) {
          await saveRawRecord(accountId, vid, 'queryMonthStats', { month: ym, ...msResp.data }, ym);
          recordsSynced++;
        }
      }

      // Phase 4: 总览统计 & 停车位
      await updateCursor('data_page', '同步车辆总览与停车位', 0, 0, vid);
      await sleep(350);
      const dpResp = await xiaomiApi.getDataPage(auth, vid);
      if (dpResp?.data) {
        await saveRawRecord(accountId, vid, 'trip/dataPage', dpResp.data, 'summary');
        recordsSynced++;
      }
      try {
        await sleep(300);
        const spotResp = await xiaomiApi.getParkingSpot(auth, vid);
        if (spotResp?.data) {
          await saveRawRecord(accountId, vid, 'parking-spot', spotResp.data, 'parking');
        }
      } catch {
        // 忽略停车位非核心异常
      }

      // Phase 5 & 6: 充电月份与充电记录
      await updateCursor('charges', '同步充电记录', 0, 0, vid);
      await sleep(350);
      const cmResp = await xiaomiApi.getChargeMonths(auth, vid);
      if (cmResp?.data) {
        await saveRawRecord(accountId, vid, 'queryChargeMonths', cmResp.data as Record<string, unknown>, 'months');
      }
      const chargeMonths = expandChargeMonths(cmResp?.data);
      const doneChargeMonths = new Set<string>();
      for (let i = 0; i < chargeMonths.length; i++) {
        const cm = chargeMonths[i];
        if (doneChargeMonths.has(cm)) continue;
        // 最近 2 个月允许重刷以获取新充电记录，历史月份已存在则跳过
        if (i >= 2 && (await recordExists(accountId, vid, 'charge/month', cm))) continue;
        await updateCursor('charges', `同步充电月份 ${cm}`, i + 1, chargeMonths.length, vid);
        await sleep(350);
        const clResp = await xiaomiApi.getChargeList(auth, vid, cm, 1);
        for (const mObj of Array.isArray(clResp?.data) ? clResp.data : []) {
          if (!mObj?.month) continue;
          await saveRawRecord(accountId, vid, 'charge/month', mObj as Record<string, unknown>, mObj.month);
          doneChargeMonths.add(mObj.month);
          if (Array.isArray(mObj.list)) {
            for (const item of mObj.list) {
              await saveRawRecord(accountId, vid, 'charge/record', item);
              recordsSynced++;
            }
          }
        }
      }

      // Phase 7: 实时车况快照
      await updateCursor('status', '刷新实时车况', 0, 0, vid);
      await sleep(350);
      const statusResp = await xiaomiApi.getRefreshResults(auth, vid);
      if (statusResp?.data) {
        await saveRawRecord(accountId, vid, 'refreshResults', statusResp.data, 'latest');
        await recordStatusSnapshot(accountId, vid, statusResp.data);
        recordsSynced++;
      }

      // Phase 8: 按活跃日 + 近 7 天增量拉取行程列表
      const statRows = await pool.query<{ raw_json: Record<string, unknown> }>(
        `SELECT raw_json FROM raw_records WHERE account_id = $1 AND vid = $2 AND source = 'queryMonthStats'`,
        [accountId, vid]
      );
      const activeDays = new Set<string>(recentDays(7));
      for (const row of statRows.rows) {
        const dayStats = row.raw_json?.dayStats as { dayMileages?: Array<{ date?: string; mileage?: number }> } | undefined;
        for (const d of dayStats?.dayMileages || []) {
          if (Number(d?.mileage || 0) > 0 && /^\d{8}$/.test(String(d.date))) {
            activeDays.add(String(d.date));
          }
        }
      }
      const sortedDays = [...activeDays].sort().reverse();
      const cutoff = cstDay(-TRIP_DETAIL_RETENTION_DAYS);
      const recentSet = new Set(recentDays(3));
      const pendingTrips = new Set<string>();

      for (let i = 0; i < sortedDays.length; i++) {
        const day = sortedDays[i];
        const expired = day < cutoff;
        if (expired && emptyDays.has(day)) continue;
        // 近 3 天始终检查最新行程；历史日期已入库则跳过
        if (!recentSet.has(day) && (await recordExists(accountId, vid, 'trip/list', day))) continue;

        await updateCursor('trip_days', `同步行程列表 ${day}`, i + 1, sortedDays.length, vid);
        await sleep(350);
        const tlResp = await xiaomiApi.getTripList(auth, vid, day, 1);
        const list = Array.isArray(tlResp?.data) ? tlResp.data : [];
        for (const dayObj of list) {
          await saveRawRecord(accountId, vid, 'trip/list', dayObj);
          const tripArr = Array.isArray(dayObj.carTripList)
            ? (dayObj.carTripList as Array<{ tripId?: string }>)
            : [];
          for (const t of tripArr) {
            if (t?.tripId) pendingTrips.add(String(t.tripId));
          }
        }
        if (expired && list.length === 0) emptyDays.add(day);
      }

      // 补充检查已入库 trip/list 中缺失 detail/track 的 tripId
      const existingLists = await pool.query<{ raw_json: Record<string, unknown> }>(
        `SELECT raw_json FROM raw_records WHERE account_id = $1 AND vid = $2 AND source = 'trip/list'`,
        [accountId, vid]
      );
      for (const row of existingLists.rows) {
        const arr = Array.isArray(row.raw_json?.carTripList)
          ? (row.raw_json.carTripList as Array<{ tripId?: string }>)
          : [];
        for (const t of arr) {
          if (t?.tripId) pendingTrips.add(String(t.tripId));
        }
      }

      // Phase 9: 补拉缺失的行程详情与轨迹
      const tripIdList = [...pendingTrips];
      for (let i = 0; i < tripIdList.length; i++) {
        const tripId = tripIdList[i];
        const hasDetail = await recordExists(accountId, vid, 'trip/detail', tripId);
        const hasTrack = await recordExists(accountId, vid, 'trip/track', tripId);
        if (hasDetail && hasTrack) continue;

        await updateCursor('details', `补拉行程详情与轨迹 (${i + 1}/${tripIdList.length})`, i + 1, tripIdList.length, vid);
        if (!hasDetail) {
          await sleep(350);
          const dResp = await xiaomiApi.getTripDetail(auth, tripId, vid);
          if (dResp?.data) {
            await saveRawRecord(accountId, vid, 'trip/detail', { tripId, ...dResp.data }, tripId);
            recordsSynced++;
          }
        }
        if (!hasTrack) {
          await sleep(350);
          const tResp = await xiaomiApi.getTripTrack(auth, tripId, vid);
          if (tResp?.data) {
            await saveRawRecord(accountId, vid, 'trip/track', { tripId, ...tResp.data }, tripId);
            recordsSynced++;
          }
        }
      }
    }

    const now = new Date();
    await db
      .update(xiaomiAccounts)
      .set({
        status: 'active',
        lastSyncAt: now,
        lastSyncOkAt: now,
        lastError: null,
        syncCursor: {
          phase: 'done',
          emptyDays: [...emptyDays],
          progress: { current: 1, total: 1, label: '同步完成' },
        },
        updatedAt: now,
      })
      .where(eq(xiaomiAccounts.id, accountId));

    await db
      .update(syncLogs)
      .set({
        status: 'success',
        phase: 'done',
        recordsSynced,
        message: `同步完成，更新 ${recordsSynced} 条记录`,
        finishedAt: now,
      })
      .where(eq(syncLogs.id, logRow.id));

    return { recordsSynced, phase: 'done' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isExpired = err instanceof XiaomiAuthExpiredError;
    await db
      .update(xiaomiAccounts)
      .set({
        status: isExpired ? 'expired' : acct?.status || 'active',
        lastSyncAt: new Date(),
        lastError: msg,
        updatedAt: new Date(),
      })
      .where(eq(xiaomiAccounts.id, accountId));

    await db
      .update(syncLogs)
      .set({
        status: 'error',
        recordsSynced,
        message: msg,
        finishedAt: new Date(),
      })
      .where(eq(syncLogs.id, logRow.id));
    throw err;
  } finally {
    runningAccounts.delete(accountId);
  }
}
