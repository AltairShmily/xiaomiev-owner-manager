import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  chargingTariffs,
  rawRecords,
  syncLogs,
  userAccountPermissions,
  users,
  vehicles,
  vehicleStatusSnapshots,
  xiaomiAccounts,
} from '../db/schema.js';
import { hashPassword } from '../crypto.js';
import { saveRawRecord, upsertVehicle } from '../sync/engine.js';

const DEMO_SU7_ACCOUNT_ID = 'demo-account-su7-beijing';
const DEMO_YU7_ACCOUNT_ID = 'demo-account-yu7-hangzhou';

const pad2 = (n: number) => String(n).padStart(2, '0');

function formatCstDateTime(ms: number): string {
  const d = new Date(ms + 8 * 3600000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

function formatCstDayStr(ms: number): string {
  const d = new Date(ms + 8 * 3600000);
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}`;
}

// 生成两点之间带轻微自然弧度的仿真 GPS 轨迹点
function generateRoutePoints(
  start: [number, number],
  end: [number, number],
  count = 28,
  seed = 1
): Array<{ longitude: number; latitude: number }> {
  const pts: Array<{ longitude: number; latitude: number }> = [];
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const perpX = -dy * (0.14 * ((seed % 2 === 0 ? 1 : -1)));
  const perpY = dx * (0.14 * ((seed % 2 === 0 ? 1 : -1)));

  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const curve = Math.sin(t * Math.PI);
    const wave = Math.sin(t * Math.PI * 3 + seed) * 0.015;
    const lng = start[0] + dx * t + perpX * curve + perpX * wave;
    const lat = start[1] + dy * t + perpY * curve + perpY * wave;
    pts.push({
      longitude: Math.round(lng * 1e6) / 1e6,
      latitude: Math.round(lat * 1e6) / 1e6,
    });
  }
  return pts;
}

interface DemoPlace {
  name: string;
  coord: [number, number];
}

const BEIJING_PLACES: DemoPlace[] = [
  { name: '望京 SOHO 地下停车场', coord: [116.4809, 39.9968] },
  { name: '国贸商城南区', coord: [116.4586, 39.9089] },
  { name: '中关村软件园二期', coord: [116.2974, 40.0488] },
  { name: '北京首都国际机场 T3', coord: [116.6075, 40.0725] },
  { name: '奥林匹克森林公园南园', coord: [116.3917, 40.0152] },
  { name: '颐和园新建宫门', coord: [116.2804, 39.9923] },
  { name: '北京环球度假区停车场', coord: [116.6838, 39.8529] },
  { name: '怀柔雁栖湖国际会展中心', coord: [116.6976, 40.3887] },
];

const HANGZHOU_PLACES: DemoPlace[] = [
  { name: '杭州未来科技城欧美金融城', coord: [119.9958, 30.2812] },
  { name: '西湖风景名胜区雷峰塔', coord: [120.1489, 30.2314] },
  { name: '钱江新城来福士广场', coord: [120.2145, 30.2518] },
  { name: '杭州萧山国际机场 T4', coord: [120.4328, 30.2345] },
  { name: '良渚文化艺术中心', coord: [120.0252, 30.3694] },
  { name: '湘湖国家旅游度假区', coord: [120.2286, 30.1356] },
];

async function seedSingleDemoAccount(opts: {
  accountId: string;
  displayName: string;
  xiaomiUid: string;
  vid: string;
  carName: string;
  carModel: string;
  carPlate: string;
  parkingSpot: string;
  totalMileage: number;
  bindDays: number;
  batteryLevel: number;
  remainingRange: number;
  places: DemoPlace[];
  tripCount: number;
  chargeCount: number;
  monthCount: number;
  seedOffset: number;
  createdBy: number | null;
}) {
  const now = new Date();
  await db
    .insert(xiaomiAccounts)
    .values({
      id: opts.accountId,
      displayName: opts.displayName,
      xiaomiUid: opts.xiaomiUid,
      cUserId: `demo_c_${opts.xiaomiUid}`,
      deviceId: `demo_device_${opts.xiaomiUid}`,
      authCipher: null,
      status: 'demo',
      isDemo: true,
      syncEnabled: false,
      statusPollMinutes: 10,
      fullSyncMinutes: 60,
      syncCursor: { phase: 'done', progress: { current: 1, total: 1, label: '演示数据就绪' } },
      lastSyncAt: now,
      lastSyncOkAt: now,
      lastStatusPollAt: now,
      lastError: null,
      createdBy: opts.createdBy,
    })
    .onConflictDoUpdate({
      target: xiaomiAccounts.id,
      set: {
        displayName: opts.displayName,
        status: 'demo',
        isDemo: true,
        lastSyncAt: now,
        lastSyncOkAt: now,
        updatedAt: now,
      },
    });

  // 清理旧演示明细，确保幂等重建
  await db.delete(rawRecords).where(eq(rawRecords.accountId, opts.accountId));
  await db.delete(vehicleStatusSnapshots).where(eq(vehicleStatusSnapshots.accountId, opts.accountId));
  await db.delete(chargingTariffs).where(eq(chargingTariffs.accountId, opts.accountId));
  await db.delete(syncLogs).where(eq(syncLogs.accountId, opts.accountId));

  const carRaw = {
    vid: opts.vid,
    encodeVin: Buffer.from(opts.vid).toString('base64'),
    carName: opts.carName,
    carModel: opts.carModel,
    carPlate: opts.carPlate,
    vin: `LZM${opts.seedOffset}DEM0000008899`,
  };
  await upsertVehicle(opts.accountId, carRaw, 'own');
  await saveRawRecord(opts.accountId, opts.vid, 'getUserCarListV3', carRaw, opts.vid);

  // 默认峰谷电价配置
  await db.insert(chargingTariffs).values({
    accountId: opts.accountId,
    name: '家庭峰谷电价方案',
    mode: 'tou',
    fixedPrice: 0.58,
    dcFixedPrice: 1.38,
    touRules: [
      { label: '谷电', startHour: 22, endHour: 7, price: 0.35 },
      { label: '平峰', startHour: 7, endHour: 22, price: 0.62 },
    ],
    isDefault: true,
  });

  // 1. 生成历史月度统计（至上个月，当月留给实时总里程锚定演示）
  const nowCst = new Date(Date.now() + 8 * 3600000);
  const curY = nowCst.getUTCFullYear();
  const curM = nowCst.getUTCMonth() + 1;
  const tripMonthsByYear = new Map<string, string[]>();

  let sumHistKm = 0;
  for (let offset = opts.monthCount; offset >= 1; offset--) {
    const totalM = curY * 12 + (curM - 1) - offset;
    const y = Math.floor(totalM / 12);
    const m = (totalM % 12) + 1;
    const ym = `${y}${pad2(m)}`;
    const yStr = String(y);
    const arr = tripMonthsByYear.get(yStr) || [];
    arr.push(pad2(m));
    tripMonthsByYear.set(yStr, arr);

    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const dayMileages: Array<{ date: string; mileage: number }> = [];
    let monthKm = 0;
    let availDays = 0;
    let maxTrip = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const hash = (y * 31 + m * 17 + d * 13 + opts.seedOffset * 7) % 100;
      let km = 0;
      if (hash > 24) {
        km = hash > 88 ? Math.round((68 + (hash % 45)) * 10) / 10 : Math.round((16 + (hash % 36)) * 10) / 10;
        availDays++;
        if (km > maxTrip) maxTrip = km;
      }
      monthKm += km;
      dayMileages.push({ date: `${ym}${pad2(d)}`, mileage: km });
    }
    monthKm = Math.round(monthKm * 10) / 10;
    sumHistKm += monthKm;
    const avgEff = Math.round((13.6 + ((m + opts.seedOffset) % 5) * 0.7) * 10) / 10;
    const totalKwh = Math.round(((monthKm * avgEff) / 100) * 10) / 10;
    const noaKm = Math.round(monthKm * 0.62 * 10) / 10;
    const lccKm = Math.round(monthKm * 0.11 * 10) / 10;

    await saveRawRecord(
      opts.accountId,
      opts.vid,
      'queryMonthStats',
      {
        month: ym,
        commonStats: { monthMileage: monthKm, availDays },
        dayStats: { dayMileages, maxTripMileage: maxTrip },
        energyStats: {
          avgEnergyConsumption: String(avgEff),
          bestEnergyConsumption: String(Math.round((avgEff - 2.1) * 10) / 10),
          totalEnergyConsumption: String(totalKwh),
          drivingEnergyPercent: '82',
          tempCtrlEnergyPercent: '9',
          deviceEnergyPercent: '5',
          otherEnergyPercent: '4',
        },
        noaStats: {
          adMileage: String(Math.round((noaKm + lccKm) * 10) / 10),
          hnoaMileage: String(noaKm),
          cnoaMileage: '0.0',
          basicPilotMileage: String(lccKm),
          adDuration: Math.round((noaKm / 54) * 3600000),
          apaCnt: 8 + (m % 9),
          avpCnt: 2 + (m % 5),
        },
      },
      ym,
      `${y}-${pad2(m)}`
    );
  }

  await saveRawRecord(
    opts.accountId,
    opts.vid,
    'queryTripMonths',
    {
      list: [...tripMonthsByYear.entries()].map(([year, months]) => ({ year, months })),
    },
    'catalog'
  );

  // 2. 车辆总览 dataPage & 停车位
  const realTotalMileage = Math.max(opts.totalMileage, Math.round((sumHistKm + 426) * 10) / 10);
  const adRatio = opts.seedOffset === 1 ? 70.1 : 64.8;
  const adKmTotal = Math.round((realTotalMileage * adRatio) / 100);
  await saveRawRecord(
    opts.accountId,
    opts.vid,
    'trip/dataPage',
    {
      stat: {
        carBindDays: String(opts.bindDays),
        totalMileage: String(realTotalMileage),
        carModel: opts.carModel,
      },
      energyStat: {
        avyEnergyConsumption: String(opts.seedOffset === 1 ? 14.2 : 15.6),
        title: '能效领跑者',
        rank: opts.seedOffset === 1 ? '前 12%' : '前 18%',
      },
      noaStat: {
        adMileagePercent: String(adRatio),
        adMileage: String(adKmTotal),
        humanMileage: String(Math.max(0, Math.round(realTotalMileage - adKmTotal))),
        humanMileagePercent: String(Math.round((100 - adRatio) * 10) / 10),
      },
    },
    'summary'
  );

  await saveRawRecord(
    opts.accountId,
    opts.vid,
    'parking-spot',
    { parkingSpotNumber: opts.parkingSpot },
    'parking'
  );

  // 3. 实时 24 项车况 refreshResults
  const refreshRaw = {
    iids: [
      { iid: '4.4.1', value: opts.batteryLevel, timestamp: Date.now() },
      { iid: '4.4.3', value: opts.remainingRange, timestamp: Date.now() },
      { iid: '13.2.1', value: realTotalMileage, timestamp: Date.now() },
      { iid: '13.3.1', value: 0, timestamp: Date.now() },
      { iid: '13.6.1', value: 0, timestamp: Date.now() },
      { iid: '7.2.1', value: opts.seedOffset === 1 ? 23.5 : 24.0, timestamp: Date.now() },
      { iid: '7.2.3', value: 22.0, timestamp: Date.now() },
      { iid: '7.1.1', value: 0, timestamp: Date.now() },
      { iid: '7.1.4', value: 0, timestamp: Date.now() },
      { iid: '7.7.13', value: 0, timestamp: Date.now() },
      { iid: '7.7.12', value: 0, timestamp: Date.now() },
      { iid: '2.1.3', value: 2, timestamp: Date.now() },
      { iid: '2.8.3', value: 0, timestamp: Date.now() },
      { iid: '5.1.1', value: 0, timestamp: Date.now() },
      { iid: '5.2.1', value: 0, timestamp: Date.now() },
      { iid: '5.3.1', value: 0, timestamp: Date.now() },
      { iid: '5.4.1', value: 0, timestamp: Date.now() },
      { iid: '9.1.1', value: 288, timestamp: Date.now() },
      { iid: '9.2.1', value: 286, timestamp: Date.now() },
      { iid: '9.3.1', value: 285, timestamp: Date.now() },
      { iid: '9.4.1', value: 287, timestamp: Date.now() },
      { iid: '9.5.1', value: 0, timestamp: Date.now() },
      { iid: '13.11.4', value: 0, timestamp: Date.now() },
      { iid: '13.11.5', value: Date.now() - 18 * 3600000, timestamp: Date.now() },
    ],
  };
  await saveRawRecord(opts.accountId, opts.vid, 'refreshResults', refreshRaw, 'latest');

  // 4. 生成真实感历史行程（trip/list + trip/detail + trip/track）
  const tripsByDay = new Map<string, Record<string, unknown>[]>();
  const nowMs = Date.now();
  const baseHours = [8, 18, 9, 14, 19, 10, 21, 7, 16, 12];

  for (let i = 0; i < opts.tripCount; i++) {
    const daysAgo = i === 0 ? 0 : i === 1 ? 1 : Math.floor(i * 1.45);
    const hour = baseHours[(i + opts.seedOffset) % baseHours.length];
    const minute = (i * 17 + opts.seedOffset * 9) % 50;

    // 构造北京时间对应的时间戳
    const dayBase = new Date(nowMs - daysAgo * 86400000 + 8 * 3600000);
    const startMs =
      Date.UTC(dayBase.getUTCFullYear(), dayBase.getUTCMonth(), dayBase.getUTCDate(), hour, minute, 0) -
      8 * 3600000;

    const fromIdx = i % opts.places.length;
    const toIdx = (fromIdx + 1 + (i % (opts.places.length - 1))) % opts.places.length;
    const fromPlace = opts.places[fromIdx];
    const toPlace = opts.places[toIdx];

    // 粗略估算两点球面距离再乘以道路绕行系数
    const dLat = (toPlace.coord[1] - fromPlace.coord[1]) * 111;
    const dLng = (toPlace.coord[0] - fromPlace.coord[0]) * 88;
    const straightKm = Math.sqrt(dLat * dLat + dLng * dLng);
    const distanceKm = Math.max(3.8, Math.round(straightKm * 1.32 * 10) / 10);
    const avgSpeed = Math.round((distanceKm > 35 ? 56 : 31 + ((i * 5) % 16)) * 10) / 10;
    const maxSpeed = Math.round(distanceKm > 35 ? 118 + (i % 14) : 68 + ((i * 7) % 34));
    const durationMin = Math.max(12, Math.round((distanceKm / avgSpeed) * 60));
    const endMs = startMs + durationMin * 60000;
    const effPer100 = Math.round((12.4 + ((i * 3 + opts.seedOffset) % 10) * 0.85) * 10) / 10;
    const energyKwh = Math.round(((distanceKm * effPer100) / 100) * 100) / 100;
    const noaRatio = distanceKm > 15 ? 0.74 : 0.42;
    const noaMeters = Math.round(distanceKm * 1000 * noaRatio);
    const tripId = `demo_${opts.seedOffset}_trip_${pad2(i + 1)}`;

    const dayStr = formatCstDayStr(startMs);
    const summaryItem = {
      tripId,
      drivingMileage: Math.round(distanceKm * 1000),
      drivingDuration: durationMin * 60000,
      startLocation: fromPlace.name,
      endLocation: toPlace.name,
      tripStartTime: startMs,
      tripEndTime: endMs,
    };
    const arr = tripsByDay.get(dayStr) || [];
    arr.push(summaryItem);
    tripsByDay.set(dayStr, arr);

    const detailObj = {
      tripId,
      tripStartTime: formatCstDateTime(startMs),
      tripEndTime: formatCstDateTime(endMs),
      drivingMileage: Math.round(distanceKm * 1000),
      drivingDuration: durationMin * 60000,
      avgSpeed,
      maxSpeed,
      tripStartLongitude: fromPlace.coord[0],
      tripStartLatitude: fromPlace.coord[1],
      tripEndLongitude: toPlace.coord[0],
      tripEndLatitude: toPlace.coord[1],
      tripStartLocation: fromPlace.name,
      tripEndLocation: toPlace.name,
      totalPowerConsumption: String(energyKwh),
      tripEnergyConsumption: String(effPer100),
      idlePowerConsumption: String(Math.round((0.1 + (i % 3) * 0.1) * 10) / 10),
      noaMileage: noaMeters,
      noaMileagePercent: Math.round(noaRatio * 100),
      drivingPerformance: [
        { item: '安全', score: 86 + ((i * 3) % 13) },
        { item: '节能', score: 80 + ((i * 5) % 18) },
        { item: '舒适', score: 84 + ((i * 7) % 14) },
        { item: '智能', score: 78 + ((i * 4) % 20) },
        { item: '文明', score: 90 + (i % 9) },
      ],
      energyPerformance: [
        { item: '驱动', score: 82 + (i % 6) },
        { item: '温控', score: 7 + (i % 4) },
        { item: '设备', score: 4 + (i % 3) },
        { item: '其他', score: Math.max(1, 7 - (i % 6) - (i % 4) - (i % 3)) },
      ],
    };
    await saveRawRecord(opts.accountId, opts.vid, 'trip/detail', detailObj, tripId, dayStr.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3'));

    const trackPoints = generateRoutePoints(fromPlace.coord, toPlace.coord, 30, i + opts.seedOffset);
    await saveRawRecord(
      opts.accountId,
      opts.vid,
      'trip/track',
      { tripId, locationTrack: trackPoints },
      tripId,
      dayStr.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')
    );
  }

  for (const [dayStr, carTripList] of tripsByDay.entries()) {
    await saveRawRecord(
      opts.accountId,
      opts.vid,
      'trip/list',
      { dayStr, carTripList },
      dayStr,
      dayStr.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')
    );
  }

  // 5. 生成充电记录（混合快充 DC 与家充慢充 AC）
  for (let i = 0; i < opts.chargeCount; i++) {
    const daysAgo = 2 + i * 6;
    const isDC = i % 2 === 0;
    const startHour = isDC ? 19 - (i % 5) : 22 + (i % 2);
    const dayBase = new Date(nowMs - daysAgo * 86400000 + 8 * 3600000);
    const startMs =
      Date.UTC(dayBase.getUTCFullYear(), dayBase.getUTCMonth(), dayBase.getUTCDate(), startHour % 24, 15, 0) -
      8 * 3600000;
    const energy = Math.round((isDC ? 38 + (i % 5) * 6.4 : 42 + (i % 4) * 5.2) * 10) / 10;
    const batteryEnergy = Math.round(energy * (isDC ? 0.93 : 0.90) * 10) / 10;
    const duration = isDC ? (34 + (i % 4) * 9) * 60 : (360 + (i % 3) * 55) * 60;
    const startSoc = 22 + (i % 4) * 6;
    const endSoc = Math.min(95, startSoc + Math.round(energy * 0.95));
    const chargeId = `demo_${opts.seedOffset}_chg_${pad2(i + 1)}`;
    const placeName = isDC
      ? `${opts.places[(i + 1) % opts.places.length].name} 超充站`
      : '家用交流充电桩';

    await saveRawRecord(
      opts.accountId,
      opts.vid,
      'charge/record',
      {
        chargeId,
        startTime: startMs,
        energy,
        batteryEnergy,
        duration,
        type: isDC ? 'DC' : 'AC',
        location: placeName,
        startSoc,
        endSoc,
      },
      chargeId
    );
  }

  // 6. 生成近 48 小时车况快照时间线（含驻车 -> 行驶 -> 充电 -> 驻车 + 1条历史低胎压提醒）
  const timelineSpecs: Array<{
    hoursAgo: number;
    soc: number;
    range: number;
    mileageDelta: number;
    speed: number;
    temp: number;
    state: 'parked' | 'driving' | 'charging';
    lowTire?: boolean;
  }> = [
    { hoursAgo: 44, soc: 64, range: 372, mileageDelta: -68.4, speed: 0, temp: 22.5, state: 'parked' },
    { hoursAgo: 38, soc: 63, range: 366, mileageDelta: -68.4, speed: 0, temp: 23.0, state: 'parked' },
    { hoursAgo: 32, soc: 58, range: 334, mileageDelta: -42.0, speed: 46, temp: 23.5, state: 'driving' },
    { hoursAgo: 28, soc: 51, range: 294, mileageDelta: -24.6, speed: 52, temp: 24.0, state: 'driving', lowTire: true },
    { hoursAgo: 24, soc: 49, range: 284, mileageDelta: -24.6, speed: 0, temp: 23.0, state: 'parked' },
    { hoursAgo: 18, soc: 34, range: 196, mileageDelta: -12.4, speed: 38, temp: 24.5, state: 'driving' },
    { hoursAgo: 14, soc: 26, range: 148, mileageDelta: 0, speed: 0, temp: 23.0, state: 'parked' },
    { hoursAgo: 12, soc: 42, range: 242, mileageDelta: 0, speed: 0, temp: 24.0, state: 'charging' },
    { hoursAgo: 10, soc: 66, range: 382, mileageDelta: 0, speed: 0, temp: 24.5, state: 'charging' },
    { hoursAgo: 8, soc: 86, range: 498, mileageDelta: 0, speed: 0, temp: 23.5, state: 'charging' },
    { hoursAgo: 5, soc: 85, range: 492, mileageDelta: 0, speed: 0, temp: 23.0, state: 'parked' },
    { hoursAgo: 2, soc: opts.batteryLevel, range: opts.remainingRange, mileageDelta: 0, speed: 0, temp: 23.5, state: 'parked' },
  ];

  for (const s of timelineSpecs) {
    const ts = new Date(nowMs - s.hoursAgo * 3600000);
    const tireKpa = {
      fl: 288,
      fr: 286,
      rl: s.lowTire ? 212 : 285,
      rr: 287,
    };
    const alerts = s.lowTire
      ? [
          {
            type: 'tire_low',
            title: '左后轮低胎压提醒',
            detail: '左后轮胎压曾降至 212 kPa（低于 220 kPa 阈值），后续补气已恢复正常。',
          },
        ]
      : [];

    await db.insert(vehicleStatusSnapshots).values({
      accountId: opts.accountId,
      vid: opts.vid,
      batteryLevel: s.soc,
      remainingRange: s.range,
      totalMileage: Math.round((realTotalMileage + s.mileageDelta) * 10) / 10,
      speed: s.speed,
      inTemp: s.temp,
      targetTemp: 22,
      gear: s.state === 'driving' ? 3 : 0,
      acOn: s.state === 'driving' ? 1 : 0,
      lockState: s.state === 'driving' ? 1 : 2,
      vehicleState: s.state,
      tireKpa,
      alerts,
      rawJson: refreshRaw,
      sampledAt: ts,
    });
  }

  await db.insert(syncLogs).values({
    accountId: opts.accountId,
    triggerType: 'demo',
    status: 'success',
    phase: 'done',
    recordsSynced: opts.tripCount * 2 + opts.chargeCount + opts.monthCount,
    message: '演示数据已初始化完成',
    startedAt: now,
    finishedAt: now,
  });
}

export async function seedDemoData(createdBy: number | null = null): Promise<{
  accounts: string[];
  demoViewerCreated: boolean;
}> {
  await seedSingleDemoAccount({
    accountId: DEMO_SU7_ACCOUNT_ID,
    displayName: '演示主号 · 北京通勤',
    xiaomiUid: '10086001',
    vid: 'DEMO-SU7-MAX-001',
    carName: '我的小米 SU7 Max',
    carModel: '小米 SU7 Max 创始版',
    carPlate: '京A·D8899',
    parkingSpot: 'B3-A12',
    totalMileage: 32588.4,
    bindDays: 539,
    batteryLevel: 82,
    remainingRange: 475,
    places: BEIJING_PLACES,
    tripCount: 30,
    chargeCount: 14,
    monthCount: 12,
    seedOffset: 1,
    createdBy,
  });

  await seedSingleDemoAccount({
    accountId: DEMO_YU7_ACCOUNT_ID,
    displayName: '演示副号 · 杭州家庭',
    xiaomiUid: '10086002',
    vid: 'DEMO-YU7-PRO-002',
    carName: '家庭小米 YU7 Pro',
    carModel: '小米 YU7 Pro 四驱版',
    carPlate: '浙A·D6677',
    parkingSpot: 'B2-C08',
    totalMileage: 12460.2,
    bindDays: 218,
    batteryLevel: 76,
    remainingRange: 512,
    places: HANGZHOU_PLACES,
    tripCount: 18,
    chargeCount: 9,
    monthCount: 8,
    seedOffset: 2,
    createdBy,
  });

  // 同时创建一个只读家庭成员演示用户（若不存在），仅授权访问「杭州家庭」账号，便于验收多用户 RBAC
  let demoViewerCreated = false;
  const [existingFamily] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, 'family'))
    .limit(1);

  let familyUserId = existingFamily?.id;
  if (!familyUserId) {
    const [inserted] = await db
      .insert(users)
      .values({
        username: 'family',
        displayName: '家人（只读演示）',
        passwordHash: hashPassword('family123'),
        role: 'viewer',
        isActive: true,
        tokenVersion: 1,
      })
      .returning({ id: users.id });
    familyUserId = inserted.id;
    demoViewerCreated = true;
  }

  await db
    .insert(userAccountPermissions)
    .values({
      userId: familyUserId,
      accountId: DEMO_YU7_ACCOUNT_ID,
      accessLevel: 'read',
    })
    .onConflictDoNothing();

  return {
    accounts: [DEMO_SU7_ACCOUNT_ID, DEMO_YU7_ACCOUNT_ID],
    demoViewerCreated,
  };
}

export async function clearDemoData(): Promise<number> {
  const deleted = await db
    .delete(xiaomiAccounts)
    .where(eq(xiaomiAccounts.isDemo, true))
    .returning({ id: xiaomiAccounts.id });
  return deleted.length;
}
