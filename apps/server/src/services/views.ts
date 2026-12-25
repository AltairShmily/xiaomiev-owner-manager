import { and, desc, eq } from 'drizzle-orm';
import { db, pool } from '../db/index.js';
import {
  chargingTariffs,
  rawRecords,
  vehicles,
  vehicleStatusSnapshots,
  xiaomiAccounts,
} from '../db/schema.js';
import { parseRefreshResults } from '../xiaomi/constants.js';
import { isAccountSyncing } from '../sync/engine.js';

function parseTimeMs(v: unknown): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v > 1e11 ? v : v * 1000;
  const s = String(v).trim();
  if (/^\d{10,}$/.test(s)) {
    const n = Number(s);
    return n > 1e11 ? n : n * 1000;
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const t = Date.parse(s.replace(' ', 'T'));
    if (!Number.isNaN(t)) return t;
  }
  const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) - 8 * 3600000;
  }
  const t = Date.parse(s.replace(' ', 'T'));
  return Number.isNaN(t) ? null : t;
}

function cstDateStr(ms: number): string {
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
}

function cstHour(ms: number): number {
  return new Date(ms + 8 * 3600000).getUTCHours();
}

function cstWeekday(ms: number): number {
  // 0=周一 ... 6=周日
  const d = new Date(ms + 8 * 3600000).getUTCDay();
  return d === 0 ? 6 : d - 1;
}

export interface TariffConfig {
  mode: 'fixed' | 'tou';
  fixedPrice: number;
  dcFixedPrice: number;
  touRules: Array<{ label: string; startHour: number; endHour: number; price: number }>;
}

const DEFAULT_TARIFF: TariffConfig = {
  mode: 'tou',
  fixedPrice: 0.58,
  dcFixedPrice: 1.35,
  touRules: [
    { label: '谷电', startHour: 22, endHour: 7, price: 0.35 },
    { label: '平峰', startHour: 7, endHour: 22, price: 0.62 },
  ],
};

function hourInRange(h: number, start: number, end: number): boolean {
  if (start === end) return true;
  if (start < end) return h >= start && h < end;
  return h >= start || h < end;
}

export function estimateChargeCost(
  charge: Record<string, unknown>,
  tariff: TariffConfig
): { cost: number; unitPrice: number; label: string } {
  const energy = Number(charge.energy || 0);
  if (!Number.isFinite(energy) || energy <= 0) return { cost: 0, unitPrice: 0, label: '—' };
  const isDC = charge.type === 'DC';
  if (isDC) {
    const p = tariff.dcFixedPrice || 1.35;
    return { cost: Math.round(energy * p * 100) / 100, unitPrice: p, label: '快充估价' };
  }
  if (tariff.mode === 'fixed' || !tariff.touRules.length) {
    const p = tariff.fixedPrice || 0.58;
    return { cost: Math.round(energy * p * 100) / 100, unitPrice: p, label: '家充固定电价' };
  }
  const startMs = parseTimeMs(charge.startTime);
  const durSec = Math.max(60, Number(charge.duration || 3600));
  if (startMs == null) {
    const p = tariff.fixedPrice || 0.58;
    return { cost: Math.round(energy * p * 100) / 100, unitPrice: p, label: '峰谷均值' };
  }

  // 按 15 分钟切片计算峰谷加权单价
  const slices = Math.min(96, Math.max(1, Math.round(durSec / 900)));
  const stepMs = (durSec * 1000) / slices;
  let totalUnit = 0;
  let valleyCount = 0;
  for (let i = 0; i < slices; i++) {
    const h = cstHour(startMs + stepMs * (i + 0.5));
    const matched = tariff.touRules.find((r) => hourInRange(h, r.startHour, r.endHour));
    const price = matched ? matched.price : tariff.fixedPrice;
    totalUnit += price;
    if (matched && matched.price <= tariff.fixedPrice) valleyCount++;
  }
  const avgPrice = Math.round((totalUnit / slices) * 1000) / 1000;
  const cost = Math.round(energy * avgPrice * 100) / 100;
  const label = valleyCount / slices >= 0.6 ? '谷电为主' : '峰谷混算';
  return { cost, unitPrice: avgPrice, label };
}

export async function resolveTariff(accountId: string): Promise<TariffConfig> {
  const [row] = await db
    .select()
    .from(chargingTariffs)
    .where(and(eq(chargingTariffs.accountId, accountId), eq(chargingTariffs.isDefault, true)))
    .limit(1);
  if (!row) return DEFAULT_TARIFF;
  return {
    mode: row.mode === 'tou' ? 'tou' : 'fixed',
    fixedPrice: row.fixedPrice,
    dcFixedPrice: row.dcFixedPrice,
    touRules: Array.isArray(row.touRules) ? row.touRules : [],
  };
}

export async function getVehicleViews(accountId: string, requestedVid?: string) {
  const [account] = await db
    .select()
    .from(xiaomiAccounts)
    .where(eq(xiaomiAccounts.id, accountId))
    .limit(1);
  if (!account) throw new Error('账号不存在');

  const vehicleRows = await db
    .select()
    .from(vehicles)
    .where(eq(vehicles.accountId, accountId));
  const activeVehicle =
    (requestedVid ? vehicleRows.find((v) => v.vid === requestedVid) : vehicleRows[0]) ||
    vehicleRows[0] ||
    null;
  const vid = activeVehicle?.vid || '';

  const tariff = await resolveTariff(accountId);

  if (!vid) {
    return {
      account: {
        id: account.id,
        displayName: account.displayName,
        status: account.status,
        isDemo: account.isDemo,
        syncing: isAccountSyncing(account.id),
        lastSyncOkAt: account.lastSyncOkAt,
        lastError: account.lastError,
        cursor: account.syncCursor,
      },
      vehicle: null,
      vehicles: [],
      status: parseRefreshResults(null),
      summary: null,
      parking: null,
      months: [],
      charges: [],
      trips: [],
      mileage: { points: [], statsThrough: null, current: null, today: cstDateStr(Date.now()), tail: null },
      analytics: null,
      tariff,
      counts: [],
    };
  }

  const take = async (source: string, limit = 500) => {
    const r = await pool.query<{ biz_key: string; occurred_on: string | null; raw_json: Record<string, unknown> }>(
      `SELECT biz_key, occurred_on, raw_json FROM raw_records
       WHERE account_id = $1 AND vid = $2 AND source = $3
       ORDER BY occurred_on DESC NULLS LAST, id DESC LIMIT $4`,
      [accountId, vid, source, limit]
    );
    return r.rows.map((x) => ({ key: x.biz_key, date: x.occurred_on, data: x.raw_json }));
  };

  const [statusRows, pageRows, monthRows, chargeRows, tripDetailRows, tripListRows, spotRows, countRes, latestSnap] =
    await Promise.all([
      take('refreshResults', 1),
      take('trip/dataPage', 1),
      take('queryMonthStats', 60),
      take('charge/record', 600),
      take('trip/detail', 1500),
      take('trip/list', 120),
      take('parking-spot', 1),
      pool.query<{ source: string; n: string }>(
        `SELECT source, COUNT(*)::text AS n FROM raw_records WHERE account_id = $1 AND vid = $2 GROUP BY source`,
        [accountId, vid]
      ),
      db
        .select()
        .from(vehicleStatusSnapshots)
        .where(and(eq(vehicleStatusSnapshots.accountId, accountId), eq(vehicleStatusSnapshots.vid, vid)))
        .orderBy(desc(vehicleStatusSnapshots.sampledAt))
        .limit(1),
    ]);

  const status = parseRefreshResults(statusRows[0]?.data || null);

  // 累计里程曲线
  const dayMileage = new Map<string, number>();
  for (const row of monthRows) {
    const ds = row.data?.dayStats as { dayMileages?: Array<{ date?: string; mileage?: number }> } | undefined;
    for (const d of Array.isArray(ds?.dayMileages) ? ds.dayMileages : []) {
      const s = String(d?.date || '');
      if (!/^\d{8}$/.test(s)) continue;
      dayMileage.set(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`, Number(d.mileage) || 0);
    }
  }
  const sortedDays = [...dayMileage.keys()].sort();
  const mileagePoints: Array<[string, number]> = [];
  let cumKm = 0;
  for (const d of sortedDays) {
    cumKm += dayMileage.get(d) || 0;
    mileagePoints.push([d, Math.round(cumKm * 10) / 10]);
  }
  const todayCST = cstDateStr(Date.now());
  const lastStatDay = sortedDays[sortedDays.length - 1] || null;
  const currentMileage = status.totalMileage != null && mileagePoints.length ? status.totalMileage : null;
  const mileage = {
    points: mileagePoints,
    statsThrough: lastStatDay,
    current: currentMileage,
    today: todayCST,
    tail:
      currentMileage != null &&
      lastStatDay &&
      todayCST > lastStatDay &&
      currentMileage > mileagePoints[mileagePoints.length - 1][1]
        ? ([todayCST, currentMileage] as [string, number])
        : null,
  };

  // 合并行程：优先使用字段更全的 trip/detail，缺失的由 trip/list 补充
  const tripMap = new Map<string, Record<string, unknown>>();
  for (const row of tripListRows) {
    const list = Array.isArray(row.data?.carTripList) ? (row.data.carTripList as Record<string, unknown>[]) : [];
    for (const t of list) {
      const id = String(t.tripId || '');
      if (id) tripMap.set(id, { ...t, tripId: id, dayStr: row.data.dayStr });
    }
  }
  for (const row of tripDetailRows) {
    const id = String(row.key || row.data.tripId || '');
    if (!id) continue;
    const prev = tripMap.get(id) || {};
    tripMap.set(id, { ...prev, ...row.data, tripId: id });
  }
  const trips = [...tripMap.values()].sort(
    (a, b) => (parseTimeMs(b.tripStartTime) ?? 0) - (parseTimeMs(a.tripStartTime) ?? 0)
  );

  // 充电记录附加估算电费
  const charges = chargeRows
    .map((x) => {
      const est = estimateChargeCost(x.data, tariff);
      return {
        ...x.data,
        key: x.key,
        date: x.date,
        estimatedCost: est.cost,
        unitPrice: est.unitPrice,
        priceLabel: est.label,
      };
    })
    .sort((a, b) => (parseTimeMs((b as Record<string, unknown>).startTime) ?? 0) - (parseTimeMs((a as Record<string, unknown>).startTime) ?? 0));

  // 计算控制台 & 能效分析聚合指标
  const nowMs = Date.now();
  const todayStr = cstDateStr(nowMs);
  const yesterdayStr = cstDateStr(nowMs - 86400000);
  const ms30 = nowMs - 30 * 86400000;
  const ms60 = nowMs - 60 * 86400000;

  const getTripKwh = (t: Record<string, unknown>): number => {
    const tp = Number(t.totalPowerConsumption);
    if (t.totalPowerConsumption != null && t.totalPowerConsumption !== '' && Number.isFinite(tp) && tp >= 0) {
      return tp;
    }
    const dKm = Number(t.drivingMileage || 0) / 1000;
    const per100 = Number(t.tripEnergyConsumption);
    if (dKm > 0 && Number.isFinite(per100) && per100 > 0) {
      return Math.round(((per100 * dKm) / 100) * 100) / 100;
    }
    return 0;
  };

  const getTripEffPer100 = (t: Record<string, unknown>): number => {
    const per100 = Number(t.tripEnergyConsumption);
    if (t.tripEnergyConsumption != null && t.tripEnergyConsumption !== '' && Number.isFinite(per100) && per100 > 0) {
      return per100;
    }
    const dKm = Number(t.drivingMileage || 0) / 1000;
    const kwh = getTripKwh(t);
    return dKm > 0.3 && kwh > 0 ? Math.round((kwh / dKm) * 1000) / 10 : 0;
  };

  const getTripNoaKm = (t: Record<string, unknown>): number => {
    const raw = t.noaMileage;
    if (raw == null || raw === '') return 0;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return 0;
    const tripKm = Number(t.drivingMileage || 0) / 1000;
    return tripKm > 0 && n > tripKm * 2 ? n / 1000 : n;
  };

  const summarizeTrips = (list: Record<string, unknown>[]) => {
    let km = 0;
    let min = 0;
    let energyKwh = 0;
    let noaKm = 0;
    let maxSpeed = 0;
    let dayMin = 0;
    let nightMin = 0;
    let lowCnt = 0;
    let midCnt = 0;
    let highCnt = 0;
    const activeDays = new Set<string>();

    for (const t of list) {
      const dKm = Number(t.drivingMileage || 0) / 1000;
      const dMin = Number(t.drivingDuration || 0) / 60000;
      const eKwh = getTripKwh(t);
      const eff = getTripEffPer100(t);
      const nKm = getTripNoaKm(t);
      const spd = Number(t.maxSpeed || 0);
      km += dKm;
      min += dMin;
      energyKwh += eKwh;
      noaKm += nKm;
      if (dKm >= 5 && spd > maxSpeed) maxSpeed = spd;
      const startMs = parseTimeMs(t.tripStartTime);
      if (startMs != null) {
        activeDays.add(cstDateStr(startMs));
        const h = cstHour(startMs);
        if (h >= 6 && h < 18) dayMin += dMin;
        else nightMin += dMin;
      }
      if (dKm > 0.5 && eff > 0) {
        if (eff <= 15) lowCnt++;
        else if (eff <= 20) midCnt++;
        else highCnt++;
      }
    }
    const avgConsumption = km > 0 ? (energyKwh / km) * 100 : 0; // kWh/100km
    const avgSpeed = min > 0 ? km / (min / 60) : 0;
    const effTotal = lowCnt + midCnt + highCnt;
    return {
      count: list.length,
      km: Math.round(km * 10) / 10,
      min: Math.round(min),
      energyKwh: Math.round(energyKwh * 10) / 10,
      avgConsumption: Math.round(avgConsumption * 10) / 10,
      avgSpeed: Math.round(avgSpeed * 10) / 10,
      maxSpeed: Math.round(maxSpeed),
      noaKm: Math.round(noaKm * 10) / 10,
      activeDays: activeDays.size,
      dayRatio: dayMin + nightMin > 0 ? Math.round((dayMin / (dayMin + nightMin)) * 100) : 50,
      nightRatio: dayMin + nightMin > 0 ? 100 - Math.round((dayMin / (dayMin + nightMin)) * 100) : 50,
      effDist: {
        low: effTotal > 0 ? Math.round((lowCnt / effTotal) * 100) : 0,
        mid: effTotal > 0 ? Math.round((midCnt / effTotal) * 100) : 0,
        high: effTotal > 0 ? Math.max(0, 100 - Math.round((lowCnt / effTotal) * 100) - Math.round((midCnt / effTotal) * 100)) : 0,
      },
    };
  };

  const todayTrips = trips.filter((t) => {
    const ms = parseTimeMs(t.tripStartTime);
    return ms != null && cstDateStr(ms) === todayStr;
  });
  const yesterdayTrips = trips.filter((t) => {
    const ms = parseTimeMs(t.tripStartTime);
    return ms != null && cstDateStr(ms) === yesterdayStr;
  });
  const last30Trips = trips.filter((t) => {
    const ms = parseTimeMs(t.tripStartTime);
    return ms != null && ms >= ms30;
  });
  const prev30Trips = trips.filter((t) => {
    const ms = parseTimeMs(t.tripStartTime);
    return ms != null && ms >= ms60 && ms < ms30;
  });

  const last30Charges = charges.filter((c) => {
    const ms = parseTimeMs((c as Record<string, unknown>).startTime);
    return ms != null && ms >= ms30;
  });
  const prev30Charges = charges.filter((c) => {
    const ms = parseTimeMs((c as Record<string, unknown>).startTime);
    return ms != null && ms >= ms60 && ms < ms30;
  });

  // 24小时 & 周内出行分布 + 距离区间能耗 + 常用路线能效
  const hourlyCounts = new Array<number>(24).fill(0);
  const weekdayCounts = new Array<number>(7).fill(0);
  const chargeHourly = new Array<number>(24).fill(0);
  const distBuckets = [
    { label: '超短途 (<5km)', km: 0, kwh: 0, count: 0 },
    { label: '短途 (5-15km)', km: 0, kwh: 0, count: 0 },
    { label: '中途 (15-40km)', km: 0, kwh: 0, count: 0 },
    { label: '长途 (40-100km)', km: 0, kwh: 0, count: 0 },
    { label: '超长途 (≥100km)', km: 0, kwh: 0, count: 0 },
  ];
  const routeMap = new Map<string, { route: string; count: number; km: number; min: number; kwh: number }>();

  // 近30天每日趋势（能耗与里程）
  const dailyTrendMap = new Map<string, { date: string; km: number; kwh: number; count: number }>();

  for (const t of trips) {
    const ms = parseTimeMs(t.tripStartTime);
    const dKm = Number(t.drivingMileage || 0) / 1000;
    const dMin = Number(t.drivingDuration || 0) / 60000;
    const eKwh = getTripKwh(t);
    if (ms != null) {
      hourlyCounts[cstHour(ms)]++;
      weekdayCounts[cstWeekday(ms)]++;
      const dKey = cstDateStr(ms);
      if (ms >= ms30) {
        const cur = dailyTrendMap.get(dKey) || { date: dKey, km: 0, kwh: 0, count: 0 };
        cur.km += dKm;
        cur.kwh += eKwh;
        cur.count++;
        dailyTrendMap.set(dKey, cur);
      }
    }
    const idx = dKm < 5 ? 0 : dKm < 15 ? 1 : dKm < 40 ? 2 : dKm < 100 ? 3 : 4;
    distBuckets[idx].km += dKm;
    distBuckets[idx].kwh += eKwh;
    distBuckets[idx].count++;

    const from = String(t.tripStartLocation || '').trim();
    const to = String(t.tripEndLocation || '').trim();
    if (from && to) {
      const rKey = `${from} → ${to}`;
      const rObj = routeMap.get(rKey) || { route: rKey, count: 0, km: 0, min: 0, kwh: 0 };
      rObj.count++;
      rObj.km += dKm;
      rObj.min += dMin;
      rObj.kwh += eKwh;
      routeMap.set(rKey, rObj);
    }
  }

  for (const c of charges) {
    const ms = parseTimeMs((c as Record<string, unknown>).startTime);
    if (ms != null) chargeHourly[cstHour(ms)]++;
  }

  const dailyTrend = [...dailyTrendMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((x) => ({
      date: x.date,
      km: Math.round(x.km * 10) / 10,
      avgConsumption: x.km > 0 ? Math.round((x.kwh / x.km) * 1000) / 10 : 0,
      count: x.count,
    }));

  const frequentRoutes = [...routeMap.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((r) => ({
      route: r.route,
      count: r.count,
      avgKm: Math.round((r.km / r.count) * 10) / 10,
      avgMin: Math.round(r.min / r.count),
      avgConsumption: r.km > 0 ? Math.round((r.kwh / r.km) * 1000) / 10 : 0,
    }));

  const topEnergyTrips = trips
    .map((t) => ({ ...t, computedPowerKwh: getTripKwh(t), computedEffPer100: getTripEffPer100(t) }))
    .filter((t) => t.computedPowerKwh > 0)
    .sort((a, b) => b.computedPowerKwh - a.computedPowerKwh)
    .slice(0, 6);

  const topAvgConsumptionTrips = trips
    .filter((t) => Number(t.drivingMileage || 0) >= 1500 && getTripEffPer100(t) > 0)
    .map((t) => ({
      ...t,
      avgEff: getTripEffPer100(t),
    }))
    .sort((a, b) => b.avgEff - a.avgEff)
    .slice(0, 6);

  const analytics = {
    today: summarizeTrips(todayTrips),
    yesterday: summarizeTrips(yesterdayTrips),
    last30: {
      ...summarizeTrips(last30Trips),
      chargeEnergy: Math.round(last30Charges.reduce((s, x) => s + Number((x as Record<string, unknown>).energy || 0), 0) * 10) / 10,
    },
    prev30: {
      ...summarizeTrips(prev30Trips),
      chargeEnergy: Math.round(prev30Charges.reduce((s, x) => s + Number((x as Record<string, unknown>).energy || 0), 0) * 10) / 10,
    },
    allTime: summarizeTrips(trips),
    dailyTrend,
    hourlyCounts,
    weekdayCounts,
    chargeHourly,
    distanceBuckets: distBuckets.map((b) => ({
      label: b.label,
      count: b.count,
      avgConsumption: b.km > 0 ? Math.round((b.kwh / b.km) * 1000) / 10 : 0,
    })),
    frequentRoutes,
    topEnergyTrips,
    topAvgConsumptionTrips,
  };

  return {
    account: {
      id: account.id,
      displayName: account.displayName,
      status: account.status,
      isDemo: account.isDemo,
      syncing: isAccountSyncing(account.id),
      lastSyncOkAt: account.lastSyncOkAt,
      lastError: account.lastError,
      cursor: account.syncCursor,
    },
    vehicle: {
      ...activeVehicle.rawJson,
      vid: activeVehicle.vid,
      carName: activeVehicle.carName,
      carModel: activeVehicle.carModel,
      carPlate: activeVehicle.carPlate,
      relationType: activeVehicle.relationType,
      vehicleState: latestSnap[0]?.vehicleState || 'parked',
    },
    vehicles: vehicleRows.map((v) => ({
      vid: v.vid,
      carName: v.carName,
      carModel: v.carModel,
      carPlate: v.carPlate,
      relationType: v.relationType,
      syncEnabled: v.syncEnabled,
    })),
    status,
    summary: pageRows[0]?.data || null,
    parking: spotRows[0]?.data || null,
    months: monthRows.map((x) => ({ ...x.data, key: x.key })).sort((a, b) => String((a as Record<string, unknown>).month || a.key).localeCompare(String((b as Record<string, unknown>).month || b.key))),
    charges,
    trips,
    mileage,
    analytics,
    tariff,
    counts: countRes.rows.map((r) => ({ source: r.source, n: Number(r.n) })),
  };
}

export async function getGeoData(accountId: string, vid: string, tripId?: string) {
  if (tripId) {
    const [dRes, tRes] = await Promise.all([
      pool.query<{ raw_json: Record<string, unknown> }>(
        `SELECT raw_json FROM raw_records WHERE account_id=$1 AND vid=$2 AND source='trip/detail' AND biz_key=$3 LIMIT 1`,
        [accountId, vid, tripId]
      ),
      pool.query<{ raw_json: Record<string, unknown> }>(
        `SELECT raw_json FROM raw_records WHERE account_id=$1 AND vid=$2 AND source='trip/track' AND biz_key=$3 LIMIT 1`,
        [accountId, vid, tripId]
      ),
    ]);
    const trackData = tRes.rows[0]?.raw_json;
    return {
      tripId,
      detail: dRes.rows[0]?.raw_json || null,
      track: Array.isArray(trackData?.locationTrack) ? trackData.locationTrack : [],
    };
  }

  const [dRes, tRes] = await Promise.all([
    pool.query<{ biz_key: string; raw_json: Record<string, unknown> }>(
      `SELECT biz_key, raw_json FROM raw_records WHERE account_id=$1 AND vid=$2 AND source='trip/detail' ORDER BY occurred_on DESC NULLS LAST, id DESC LIMIT 4000`,
      [accountId, vid]
    ),
    pool.query<{ biz_key: string; raw_json: Record<string, unknown> }>(
      `SELECT biz_key, raw_json FROM raw_records WHERE account_id=$1 AND vid=$2 AND source='trip/track' ORDER BY occurred_on DESC NULLS LAST, id DESC LIMIT 4000`,
      [accountId, vid]
    ),
  ]);

  const coord = (v: unknown): number | null => {
    const n = Number(v);
    return v != null && String(v).toLowerCase() !== 'null' && Number.isFinite(n) ? n : null;
  };

  const slim = (pts: unknown, maxPoints = 60): Array<[number, number]> => {
    if (!Array.isArray(pts)) return [];
    const valid = pts.filter(
      (p) => p && typeof p === 'object' && coord((p as Record<string, unknown>).longitude) != null && coord((p as Record<string, unknown>).latitude) != null
    ) as Array<{ longitude: unknown; latitude: unknown }>;
    if (valid.length <= maxPoints) {
      return valid.map((p) => [Number(p.longitude), Number(p.latitude)]);
    }
    const step = Math.max(1, Math.floor(valid.length / maxPoints));
    const out: Array<[number, number]> = [];
    for (let i = 0; i < valid.length; i += step) {
      out.push([Number(valid[i].longitude), Number(valid[i].latitude)]);
    }
    const last = valid[valid.length - 1];
    out.push([Number(last.longitude), Number(last.latitude)]);
    return out;
  };

  return {
    details: dRes.rows.map((x) => {
      const d = x.raw_json || {};
      return {
        tripId: x.biz_key,
        tripStartTime: d.tripStartTime,
        tripEndTime: d.tripEndTime,
        drivingMileage: d.drivingMileage,
        drivingDuration: d.drivingDuration,
        avgSpeed: d.avgSpeed,
        maxSpeed: d.maxSpeed,
        tripStartLongitude: coord(d.tripStartLongitude),
        tripStartLatitude: coord(d.tripStartLatitude),
        tripEndLongitude: coord(d.tripEndLongitude),
        tripEndLatitude: coord(d.tripEndLatitude),
        tripStartLocation: d.tripStartLocation,
        tripEndLocation: d.tripEndLocation,
        totalPowerConsumption: d.totalPowerConsumption,
        idlePowerConsumption: d.idlePowerConsumption,
        tripEnergyConsumption: d.tripEnergyConsumption,
        noaMileage: d.noaMileage,
        noaMileagePercent: d.noaMileagePercent,
        lccAccMileage: d.lccAccMileage,
        lccAccMileagePercent: d.lccAccMileagePercent,
        drivingPerformance: d.drivingPerformance,
        energyPerformance: d.energyPerformance,
      };
    }),
    tracks: tRes.rows.map((x) => ({
      tripId: x.biz_key,
      points: slim(x.raw_json?.locationTrack, 50),
    })),
  };
}

export async function getTripExtremes(accountId: string, vid: string) {
  const r = await pool.query<{
    tripid: string;
    start_t: string | null;
    end_t: string | null;
    mileage: number | null;
    duration: number | null;
    avgspeed: number | null;
    maxspeed: number | null;
    startloc: string | null;
    endloc: string | null;
  }>(
    `SELECT biz_key AS tripid,
      raw_json->>'tripStartTime' AS start_t,
      raw_json->>'tripEndTime' AS end_t,
      NULLIF(raw_json->>'drivingMileage','')::double precision AS mileage,
      NULLIF(raw_json->>'drivingDuration','')::double precision AS duration,
      NULLIF(raw_json->>'avgSpeed','')::double precision AS avgspeed,
      NULLIF(raw_json->>'maxSpeed','')::double precision AS maxspeed,
      raw_json->>'tripStartLocation' AS startloc,
      raw_json->>'tripEndLocation' AS endloc
     FROM raw_records
     WHERE account_id=$1 AND vid=$2 AND source='trip/detail'`,
    [accountId, vid]
  );

  const rows = r.rows
    .map((x) => ({
      tripId: x.tripid,
      start: String(x.start_t || ''),
      end: String(x.end_t || ''),
      mileage: Number(x.mileage || 0),
      duration: Number(x.duration || 0),
      avgSpeed: Number(x.avgspeed || 0),
      maxSpeed: Number(x.maxspeed || 0),
      startLoc: x.startloc || '',
      endLoc: x.endloc || '',
    }))
    .filter((x) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(x.start) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(x.end));

  const extreme = <T,>(list: T[], score: (x: T) => number | string, max = true): T | null =>
    list.reduce<T | null>((best, x) => {
      if (!best) return x;
      return (max ? score(x) > score(best) : score(x) < score(best)) ? x : best;
    }, null);

  const km = (x: (typeof rows)[number]) => x.mileage / 1000;
  const min = (x: (typeof rows)[number]) => x.duration / 60000;
  const byMileage = rows.filter((x) => x.mileage > 0);
  const byDuration = rows.filter((x) => x.duration > 0);
  const byAvg = rows.filter((x) => x.avgSpeed > 0 && x.mileage > 0);
  const byMax = rows.filter((x) => x.maxSpeed > 0 && x.mileage >= 10000);
  const maxPool = byMax.length ? byMax : rows.filter((x) => x.maxSpeed > 0);

  const defs: Array<
    [string, string, (typeof rows)[number] | null, (x: (typeof rows)[number]) => number | string, number | null, string]
  > = [
    ['longest', '单次最远', extreme(byMileage, km), km, 1, 'km'],
    ['shortest', '单次最近', extreme(byMileage, km, false), km, 1, 'km'],
    ['longestTime', '单次最久', extreme(byDuration, min), min, 0, '分钟'],
    ['shortestTime', '单次最短', extreme(byDuration, min, false), min, 0, '分钟'],
    ['earliestStart', '最早出发', extreme(rows, (x) => x.start.slice(11, 19), false), (x) => x.start.slice(11, 16), null, ''],
    ['latestStart', '最晚出发', extreme(rows, (x) => x.start.slice(11, 19)), (x) => x.start.slice(11, 16), null, ''],
    ['earliestEnd', '最早抵达', extreme(rows, (x) => x.end.slice(11, 19), false), (x) => x.end.slice(11, 16), null, ''],
    ['latestEnd', '最晚抵达', extreme(rows, (x) => x.end.slice(11, 19)), (x) => x.end.slice(11, 16), null, ''],
    ['topSpeed', '最高速度', extreme(maxPool, (x) => x.maxSpeed), (x) => x.maxSpeed, 0, 'km/h'],
    ['fastestAvg', '最快均速', extreme(byAvg, (x) => x.avgSpeed), (x) => x.avgSpeed, 1, 'km/h'],
    ['slowestAvg', '最慢均速', extreme(byAvg, (x) => x.avgSpeed, false), (x) => x.avgSpeed, 1, 'km/h'],
  ];

  const items = [];
  for (const [key, label, x, valFn, digits, unit] of defs) {
    if (!x) continue;
    const v = valFn(x);
    items.push({
      key,
      label,
      value: typeof v === 'number' ? Math.round(v * 10) / 10 : v,
      digits,
      unit,
      tripId: x.tripId,
      date: x.start.slice(0, 10),
      start: x.start.slice(11, 16),
      end: x.end.slice(11, 16),
      from: x.startLoc,
      to: x.endLoc,
    });
  }

  return { total: rows.length, speedMinKm: 10, items };
}

export async function getStatusHistory(accountId: string, vid: string, limit = 100) {
  const rows = await db
    .select()
    .from(vehicleStatusSnapshots)
    .where(and(eq(vehicleStatusSnapshots.accountId, accountId), eq(vehicleStatusSnapshots.vid, vid)))
    .orderBy(desc(vehicleStatusSnapshots.sampledAt))
    .limit(Math.min(limit, 500));

  const ascRows = rows.slice().reverse();
  const segments: Array<{
    state: string;
    startAt: string;
    endAt: string;
    durationMin: number;
  }> = [];

  for (let i = 0; i < ascRows.length; i++) {
    const cur = ascRows[i];
    const nextTime = ascRows[i + 1]?.sampledAt.getTime() ?? cur.sampledAt.getTime() + 15 * 60000;
    const prevSeg = segments[segments.length - 1];
    if (prevSeg && prevSeg.state === cur.vehicleState) {
      prevSeg.endAt = new Date(nextTime).toISOString();
      prevSeg.durationMin = Math.max(1, Math.round((nextTime - Date.parse(prevSeg.startAt)) / 60000));
    } else {
      segments.push({
        state: cur.vehicleState,
        startAt: cur.sampledAt.toISOString(),
        endAt: new Date(nextTime).toISOString(),
        durationMin: Math.max(1, Math.round((nextTime - cur.sampledAt.getTime()) / 60000)),
      });
    }
  }

  const alerts: Array<{ sampledAt: string; type: string; title: string; detail: string }> = [];
  for (const r of rows) {
    const arr = Array.isArray(r.alerts) ? r.alerts : [];
    for (const a of arr) {
      alerts.push({ sampledAt: r.sampledAt.toISOString(), ...a });
    }
  }

  const eventCounts = {
    alerts: alerts.length,
    charging: segments.filter((s) => s.state === 'charging').length,
    parked: segments.filter((s) => s.state === 'parked').length,
    driving: segments.filter((s) => s.state === 'driving').length,
  };

  return {
    eventCounts,
    alerts: alerts.slice(0, 20),
    segments,
    snapshots: rows.map((r) => ({
      id: r.id,
      sampledAt: r.sampledAt.toISOString(),
      batteryLevel: r.batteryLevel,
      remainingRange: r.remainingRange,
      totalMileage: r.totalMileage,
      speed: r.speed,
      inTemp: r.inTemp,
      targetTemp: r.targetTemp,
      gear: r.gear,
      acOn: r.acOn,
      lockState: r.lockState,
      vehicleState: r.vehicleState,
      tireKpa: r.tireKpa,
      alerts: r.alerts,
    })),
  };
}
