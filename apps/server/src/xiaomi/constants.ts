// 小米 Passport / ICCC 协议常量与实测车况 iid 字典（参考 wilsonwys/xiaomiev-cf 实测资料）
export const ICCC_BASE = 'https://mobile.iccc.xiaomiev.com/mobile';
export const ACCOUNT_BASE = 'https://account.xiaomi.com/pass';
export const SID = 'iccc_app_api';
export const CALLBACK = `${ICCC_BASE}/sts`;
export const APP_PACKAGE = 'com.mi.car.mobile';

// 公开量产机型请求头（仅用于兼容小米 Passport/ICCC App 协议校验，非任何个人设备 ID，可通过环境变量覆盖）
export const SIMULATED_DEVICE_MODEL = process.env.XIAOMI_DEVICE_MODEL || '23127PN0CC';
export const SIMULATED_DEVICE_OS_VERSION = process.env.XIAOMI_DEVICE_OS_VERSION || 'UQ1A.240105.004';
export const SIMULATED_DEVICE_NAME_B64 = Buffer.from(
  process.env.XIAOMI_DEVICE_NAME || 'Xiaomi 14',
  'utf8'
).toString('base64');

export const UA_HTTP = 'okhttp/3.14.9';
export const UA_PASSPORT =
  `Dalvik/2.1.0 (Linux; U; Android 14; ${SIMULATED_DEVICE_MODEL} Build/${SIMULATED_DEVICE_OS_VERSION}) ` +
  `APP/car.mobile APPV/26040914 MK/${SIMULATED_DEVICE_NAME_B64} ` +
  'SDKV/5.3.0 PassportSDK/5.3.0 XiaomiAccountSSO/5.3.0 ' +
  'CPN/com.mi.car.mobile passport-ui/5.3.0 ' +
  'DEVT/UGhvbmU= BRA/WGlhb21p DEVS/QW5kcm9pZA==';

export const CAR_VIEW_LIST = [
  'SIDE_VIEW_DARK',
  'TOP_VIEW_DARK',
  'OBLIQUE_VIEW_HALF',
  'SIDE_VIEW_DARK_HD',
];

// 实测 24 项实时车况 iid：电量/续航/总里程/车速/档位、座舱空调、门锁后备箱、四车窗、四轮胎压、远程启动
export const REFRESH_IIDS = [
  '4.4.1',
  '4.4.3',
  '13.2.1',
  '13.3.1',
  '13.6.1',
  '7.2.1',
  '7.2.3',
  '7.1.1',
  '7.1.4',
  '7.7.13',
  '7.7.12',
  '2.1.3',
  '2.8.3',
  '5.1.1',
  '5.2.1',
  '5.3.1',
  '5.4.1',
  '9.1.1',
  '9.2.1',
  '9.3.1',
  '9.4.1',
  '9.5.1',
  '13.11.4',
  '13.11.5',
] as const;

export const TRIP_DETAIL_RETENTION_DAYS = 365;

export interface ParsedVehicleStatus {
  batteryLevel: number | null;
  remainingRange: number | null;
  totalMileage: number | null;
  speed: number | null;
  inTemp: number | null;
  targetTemp: number | null;
  gear: number | null;
  acOn: number | null;
  defrost: number | null;
  maxCool: number | null;
  maxHeat: number | null;
  lock: number | null;
  trunk: number | null;
  windows: {
    fl: number | null;
    fr: number | null;
    rl: number | null;
    rr: number | null;
  };
  tireKpa: {
    fl: number | null;
    fr: number | null;
    rl: number | null;
    rr: number | null;
  };
  tireUnit: number | null;
  remoteStart: number | null;
  lastRemoteStart: number | null;
  timestamp: number | null;
  alerts: Array<{ type: string; title: string; detail: string }>;
}

function numOrNull(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function parseRefreshResults(raw: Record<string, unknown> | null | undefined): ParsedVehicleStatus {
  const iids = Array.isArray(raw?.iids)
    ? (raw.iids as Array<{ iid?: string; value?: unknown; timestamp?: number }>)
    : [];

  const iidVal = (code: string): unknown => {
    const it = iids.find((x) => x.iid === code);
    return it && it.value !== undefined ? it.value : null;
  };

  const tireUnit = numOrNull(iidVal('9.5.1'));
  const tireKpa = (v: unknown): number | null => {
    const n = numOrNull(v);
    if (n == null) return null;
    const unit = tireUnit ?? (n > 10 ? 0 : 1);
    if (unit === 1) return Math.round(n * 100);
    if (unit === 2) return Math.round(n * 6.894757);
    return Math.round(n >= 1000 ? n / 1000 : n);
  };

  const tires = {
    fl: tireKpa(iidVal('9.1.1')),
    fr: tireKpa(iidVal('9.2.1')),
    rl: tireKpa(iidVal('9.3.1')),
    rr: tireKpa(iidVal('9.4.1')),
  };

  const alerts: Array<{ type: string; title: string; detail: string }> = [];
  const tireLabels: Record<keyof typeof tires, string> = {
    fl: '左前轮',
    fr: '右前轮',
    rl: '左后轮',
    rr: '右后轮',
  };
  for (const key of ['fl', 'fr', 'rl', 'rr'] as const) {
    const val = tires[key];
    if (val != null && val < 220) {
      alerts.push({
        type: 'tire_low',
        title: `${tireLabels[key]}低胎压提醒`,
        detail: `${tireLabels[key]}当前胎压 ${val} kPa，低于建议阈值（220 kPa），请注意检查。`,
      });
    } else if (val != null && val > 330) {
      alerts.push({
        type: 'tire_high',
        title: `${tireLabels[key]}高胎压提醒`,
        detail: `${tireLabels[key]}当前胎压 ${val} kPa，高于常规范围（330 kPa）。`,
      });
    }
  }

  const batteryLevel = numOrNull(iidVal('4.4.1'));
  if (batteryLevel != null && batteryLevel <= 15) {
    alerts.push({
      type: 'battery_low',
      title: '低电量提醒',
      detail: `当前剩余电量仅 ${batteryLevel}%，请及时补能。`,
    });
  }

  return {
    batteryLevel,
    remainingRange: numOrNull(iidVal('4.4.3')),
    totalMileage: numOrNull(iidVal('13.2.1')),
    speed: numOrNull(iidVal('13.3.1')),
    inTemp: numOrNull(iidVal('7.2.1')),
    targetTemp: numOrNull(iidVal('7.2.3')),
    gear: numOrNull(iidVal('13.6.1')),
    acOn: numOrNull(iidVal('7.1.1')),
    defrost: numOrNull(iidVal('7.1.4')),
    maxCool: numOrNull(iidVal('7.7.13')),
    maxHeat: numOrNull(iidVal('7.7.12')),
    lock: numOrNull(iidVal('2.1.3')),
    trunk: numOrNull(iidVal('2.8.3')),
    windows: {
      fl: numOrNull(iidVal('5.1.1')),
      fr: numOrNull(iidVal('5.2.1')),
      rl: numOrNull(iidVal('5.3.1')),
      rr: numOrNull(iidVal('5.4.1')),
    },
    tireKpa: tires,
    tireUnit,
    remoteStart: numOrNull(iidVal('13.11.4')),
    lastRemoteStart: numOrNull(iidVal('13.11.5')),
    timestamp: iids[0]?.timestamp ?? null,
    alerts,
  };
}
