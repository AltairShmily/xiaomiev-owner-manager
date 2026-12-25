export interface UserInfo {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'viewer';
  isActive: boolean;
}

export interface VehicleBrief {
  id?: string;
  accountId?: string;
  vid: string;
  carName: string;
  carModel: string;
  carPlate: string;
  relationType: string;
  syncEnabled: boolean;
  vehicleState?: 'parked' | 'driving' | 'charging';
}

export interface XiaomiAccountItem {
  id: string;
  displayName: string;
  xiaomiUid: string | null;
  deviceId: string | null;
  status: 'active' | 'expired' | 'archived' | 'demo';
  isDemo: boolean;
  syncEnabled: boolean;
  statusPollMinutes: number;
  fullSyncMinutes: number;
  syncCursor: { phase?: string; progress?: { current: number; total: number; label: string } };
  lastSyncAt: string | null;
  lastSyncOkAt: string | null;
  lastStatusPollAt: string | null;
  lastError: string | null;
  syncing: boolean;
  recordCount: number;
  vehicles: VehicleBrief[];
}

export interface AppMapConfig {
  mapEnabled: boolean;
  mapProvider: 'tiles' | 'amap';
  replayEnabled: boolean;
  amapKeyConfigured: boolean;
  amapKey: string;
  amapSecurityCode: string;
}

export interface TariffConfig {
  mode: 'fixed' | 'tou';
  fixedPrice: number;
  dcFixedPrice: number;
  touRules: Array<{ label: string; startHour: number; endHour: number; price: number }>;
}

export interface ParsedStatus {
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
  windows: { fl: number | null; fr: number | null; rl: number | null; rr: number | null };
  tireKpa: { fl: number | null; fr: number | null; rl: number | null; rr: number | null };
  tireUnit: number | null;
  remoteStart: number | null;
  lastRemoteStart: number | null;
  timestamp: number | null;
  alerts: Array<{ type: string; title: string; detail: string }>;
}

export async function apiRequest<T = any>(path: string, opts: RequestInit = {}): Promise<T> {
  const resp = await fetch(path, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
    ...opts,
  });
  const text = await resp.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!resp.ok) {
    throw new Error(data?.error || `请求失败 (HTTP ${resp.status})`);
  }
  return data as T;
}

export function buildVehicleQuery(accountId: string, vid: string, extra?: Record<string, string>) {
  const params = new URLSearchParams();
  if (accountId) params.set('accountId', accountId);
  if (vid) params.set('vid', vid);
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v) params.set(k, v);
    }
  }
  return params.toString();
}
