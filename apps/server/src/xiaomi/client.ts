import crypto from 'node:crypto';
import {
  ICCC_BASE,
  ACCOUNT_BASE,
  SID,
  CALLBACK,
  APP_PACKAGE,
  UA_HTTP,
  UA_PASSPORT,
  SIMULATED_DEVICE_MODEL,
  SIMULATED_DEVICE_OS_VERSION,
  CAR_VIEW_LIST,
  REFRESH_IIDS,
} from './constants.js';

export interface XiaomiAuthPayload {
  passToken: string;
  userId: string;
  ssecurity: string;
  serviceToken: string;
  cUserId: string;
  xiaomiUserId: string;
  ph: string;
  slh: string;
  deviceId: string;
  mobileId: string;
}

export interface XiaomiDeviceItem {
  deviceId: string;
  modelName: string;
  deviceName: string;
  isBrowser: boolean;
  raw?: Record<string, unknown>;
}

export class XiaomiAuthExpiredError extends Error {
  code?: number;
  constructor(message = '小米登录态失效，请重新扫码绑定', code?: number) {
    super(message);
    this.name = 'XiaomiAuthExpiredError';
    this.code = code;
  }
}

export function parseXiaomiJson<T = Record<string, unknown>>(text: string): T {
  const cleaned = text.replace(/^\s*&&&START&&&/, '').replace('&&&START&&&', '');
  return JSON.parse(cleaned) as T;
}

export function collectCookies(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  const setCookies: string[] =
    typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : headers.get('set-cookie')
        ? [headers.get('set-cookie') as string]
        : [];

  for (const raw of setCookies) {
    for (const part of raw.split(/,(?=[^;,]+=)/)) {
      const first = part.split(';')[0]?.trim() || '';
      const idx = first.indexOf('=');
      if (idx > 0) {
        const k = first.slice(0, idx).trim();
        let v = first.slice(idx + 1).trim();
        if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
          v = v.slice(1, -1);
        }
        out[k] = v;
      }
    }
  }
  return out;
}

function passportHeaders(cookieStr: string): Record<string, string> {
  return {
    'User-Agent': UA_PASSPORT,
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: cookieStr,
  };
}

// 逐跳跟踪 Passport STS 重定向，避免 Node fetch 自动跳转时丢失中间 Set-Cookie
async function fetchLocationWithCookies(
  startUrl: string,
  baseCookie: string
): Promise<Record<string, string>> {
  const jar: Record<string, string> = {};
  let currentUrl = startUrl;
  let cookieHeader = baseCookie;

  for (let hop = 0; hop < 6; hop++) {
    const resp = await fetchWithRetry(currentUrl, {
      headers: passportHeaders(cookieHeader),
      redirect: 'manual',
    });
    const received = collectCookies(resp.headers);
    Object.assign(jar, received);

    const loc = resp.headers.get('location');
    if (resp.status >= 300 && resp.status < 400 && loc) {
      currentUrl = new URL(loc, currentUrl).toString();
      const merged = [
        baseCookie,
        ...Object.entries(jar).map(([k, v]) => `${k}=${v}`),
      ]
        .filter(Boolean)
        .join('; ');
      cookieHeader = merged;
      continue;
    }
    break;
  }
  return jar;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  attempts = 3,
  timeoutMs = 20000
): Promise<Response> {
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      lastErr = err;
      if (i < attempts) {
        await sleep(500 * i);
      }
    }
  }
  throw lastErr;
}

export async function qrInit(customDeviceId?: string): Promise<{
  qr: string;
  loginUrl: string;
  lp: string;
  timeout: number;
  deviceId: string;
}> {
  const deviceId =
    (customDeviceId || '').trim() || `an_${crypto.randomUUID().replace(/-/g, '')}`;
  const params = new URLSearchParams({
    _qrsize: '480',
    qs: `%3Fsid%3D${SID}%26_json%3Dtrue`,
    callback: CALLBACK,
    _hasLogo: 'false',
    sid: SID,
    serviceParam: '',
    _locale: 'zh_CN',
    _dc: String(Date.now()),
  });

  const resp = await fetchWithRetry(
    `https://account.xiaomi.com/longPolling/loginUrl?${params}`,
    { headers: passportHeaders(`deviceId=${deviceId}`) }
  );
  if (!resp.ok) throw new Error(`生成小米二维码失败 (HTTP ${resp.status})`);
  const data = parseXiaomiJson<{
    qr?: string;
    loginUrl?: string;
    lp?: string;
    timeout?: number | string;
  }>(await resp.text());
  if (!data.lp || !data.qr) throw new Error('小米 Passport 未返回有效二维码或长轮询地址');
  return {
    qr: data.qr,
    loginUrl: data.loginUrl || '',
    lp: data.lp,
    timeout: Number(data.timeout || 300),
    deviceId,
  };
}

export async function qrPoll(
  lpUrl: string,
  deviceId: string
): Promise<{ scanned: false } | { scanned: true; auth: XiaomiAuthPayload }> {
  const resp = await fetch(lpUrl, {
    headers: passportHeaders(`deviceId=${deviceId}`),
    signal: AbortSignal.timeout(35000),
  });
  if (resp.status !== 200) return { scanned: false };

  const data = parseXiaomiJson<{
    location?: string;
    passToken?: string;
    userId?: string | number;
    ssecurity?: string;
    cUserId?: string;
  }>(await resp.text());
  if (!data.location) return { scanned: false };

  const cookies = await fetchLocationWithCookies(data.location, `deviceId=${deviceId}`);
  const serviceToken = cookies[`${SID}_serviceToken`] || cookies.serviceToken || '';
  const cUserId = cookies.cUserId || data.cUserId || '';

  const auth: XiaomiAuthPayload = {
    passToken: data.passToken || cookies.passToken || '',
    userId: String(data.userId || ''),
    ssecurity: data.ssecurity || '',
    serviceToken,
    cUserId,
    xiaomiUserId: cUserId,
    ph: cookies[`${SID}_ph`] || cookies.ph || '',
    slh: cookies[`${SID}_slh`] || cookies.slh || '',
    deviceId,
    mobileId: crypto.randomUUID(),
  };

  if (!auth.serviceToken && !auth.passToken) {
    throw new Error('扫码成功但未获取到有效凭据，请重试');
  }
  return { scanned: true, auth };
}

// 获取小米账号下已登录设备列表，供用户选择当前登录小米汽车 App 的真实手机 deviceId
export async function getDeviceList(auth: XiaomiAuthPayload): Promise<XiaomiDeviceItem[]> {
  if (!auth.passToken || !auth.userId) {
    throw new Error('缺少 passToken 或 userId，无法获取设备列表，请重新扫码');
  }
  const params = new URLSearchParams({
    userId: auth.userId,
    page: '1',
    pageSize: '30',
    _locale: 'zh_CN',
  });
  const cookie = `passToken=${auth.passToken}; userId=${auth.userId}; deviceId=${auth.deviceId || ''}`;
  const resp = await fetchWithRetry(
    `https://account.xiaomi.com/v3/device/user/list?${params}`,
    { headers: { 'User-Agent': UA_PASSPORT, Cookie: cookie } }
  );
  if (!resp.ok) throw new Error(`获取设备列表失败 (HTTP ${resp.status})`);

  const parsed = parseXiaomiJson<{
    code?: number;
    description?: string;
    data?: { records?: Array<Record<string, unknown>> };
  }>(await resp.text());
  if (parsed.code !== 0) {
    throw new Error(`获取设备列表失败 (code=${parsed.code ?? 'unknown'}): ${parsed.description || '请重新扫码'}`);
  }

  const records = Array.isArray(parsed.data?.records) ? parsed.data.records : [];
  const mapped: XiaomiDeviceItem[] = records
    .filter((r) => typeof r.deviceId === 'string' && r.deviceId.length > 0)
    .map((r) => {
      const did = String(r.deviceId);
      const modelName = String(r.modelName || r.deviceName || r.model || did);
      const deviceName = String(r.deviceName || modelName);
      const isBrowser = did.startsWith('wb_') || /浏览器|Chrome|Firefox|Safari|Edge/i.test(modelName);
      return { deviceId: did, modelName, deviceName, isBrowser };
    });

  // 手机/实体设备排在前面，浏览器排在后面
  mapped.sort((a, b) => Number(a.isBrowser) - Number(b.isBrowser));
  return mapped;
}

export async function refreshAuth(auth: XiaomiAuthPayload): Promise<XiaomiAuthPayload> {
  if (!auth.passToken) throw new Error('缺少 passToken，无法续期');
  const params = new URLSearchParams({
    _json: 'true',
    appName: APP_PACKAGE,
    sid: SID,
    _locale: 'zh_CN',
  });
  const cookie = `passToken=${auth.passToken}; userId=${auth.userId || ''}; deviceId=${auth.deviceId || ''}`;
  const resp = await fetchWithRetry(`${ACCOUNT_BASE}/serviceLogin?${params}`, {
    headers: { 'User-Agent': UA_PASSPORT, Cookie: cookie },
  });
  const data = parseXiaomiJson<{
    code?: number;
    location?: string;
    passToken?: string;
    ssecurity?: string;
    cUserId?: string;
  }>(await resp.text());

  if (data.code !== 0 || !data.location) {
    throw new Error(`passToken 续期失败 (code=${data.code ?? 'unknown'})`);
  }

  const cookies = await fetchLocationWithCookies(data.location, cookie);
  const stableCUserId =
    auth.xiaomiUserId || auth.cUserId || cookies.cUserId || data.cUserId || '';
  const newServiceToken = cookies[`${SID}_serviceToken`] || cookies.serviceToken || '';
  if (!newServiceToken) {
    throw new Error('续期未返回新的 serviceToken');
  }

  return {
    ...auth,
    passToken: data.passToken || cookies.passToken || auth.passToken,
    serviceToken: newServiceToken,
    ssecurity: data.ssecurity || auth.ssecurity,
    cUserId: stableCUserId,
    xiaomiUserId: stableCUserId,
    ph: cookies[`${SID}_ph`] || cookies.ph || auth.ph,
    slh: cookies[`${SID}_slh`] || cookies.slh || auth.slh,
  };
}

export async function icccCall<T = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown>,
  auth: XiaomiAuthPayload
): Promise<{ code?: number; message?: string; data?: T }> {
  if (!auth?.serviceToken) throw new XiaomiAuthExpiredError('未登录小米账号');
  const cUserId = auth.xiaomiUserId || auth.cUserId;
  if (!cUserId) throw new XiaomiAuthExpiredError('缺少 cUserId，请重新扫码绑定');

  const cookieParts = [
    `serviceToken=${auth.serviceToken}`,
    `cUserId=${cUserId}`,
    auth.ph ? `ph=${auth.ph}` : '',
    auth.slh ? `slh=${auth.slh}` : '',
    auth.ssecurity ? `ssecurity=${auth.ssecurity}` : '',
  ].filter(Boolean);

  const resp = await fetchWithRetry(`${ICCC_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN',
      'User-Agent': UA_HTTP,
      'request-source': 'app',
      mobileid: auth.mobileId || crypto.randomUUID(),
      deviceostype: 'android',
      devicevendor: 'Xiaomi',
      devicemodel: SIMULATED_DEVICE_MODEL,
      deviceosversion: SIMULATED_DEVICE_OS_VERSION,
      androidsdkversion: '36',
      deviceappversion: '2.3.25',
      deviceappversionname: '2.3.25',
      deviceappversioncode: '26040914',
      devicereleasechannel: '1',
      devicepackagetype: '1',
      Cookie: cookieParts.join('; '),
    },
    body: JSON.stringify(body),
  });

  const text = await resp.text();
  let parsed: { code?: number; message?: string; desc?: string; data?: T } | null = null;
  try {
    parsed = JSON.parse(text) as { code?: number; message?: string; desc?: string; data?: T };
  } catch {
    parsed = null;
  }

  if (resp.status === 401 || parsed?.code === 401 || parsed?.code === 1003) {
    const code = parsed?.code ?? 401;
    const rawMsg = parsed?.message || parsed?.desc || '';
    if (code === 1003 || rawMsg.includes('其他设备上登录')) {
      throw new XiaomiAuthExpiredError(
        '设备会话冲突 (code=1003)：当前 deviceId 与小米汽车 App 不一致，请点击「选择设备」绑定你正在使用小米汽车 App 的手机设备',
        1003
      );
    }
    throw new XiaomiAuthExpiredError(
      `小米登录态已过期 (HTTP ${resp.status}${rawMsg ? ` · ${rawMsg}` : ''})，请点击「选择设备」或「重新扫码」`,
      code
    );
  }

  if (!resp.ok) {
    throw new Error(`ICCC ${path} HTTP ${resp.status}${parsed?.message ? `: ${parsed.message}` : ''}`);
  }
  if (!parsed) throw new Error(`ICCC ${path} 返回非 JSON 响应`);
  return parsed;
}

export const xiaomiApi = {
  getCarList: (auth: XiaomiAuthPayload) =>
    icccCall<{ ownCarList?: Record<string, unknown>[]; authorizedCarList?: Record<string, unknown>[] }>(
      '/clientbusiness/IcccUserAuthService/getUserCarListV3',
      { viewList: CAR_VIEW_LIST },
      auth
    ),
  getTripMonths: (auth: XiaomiAuthPayload, vid: string) =>
    icccCall<{ list?: Array<{ year: string; months: string[] }> }>('/trip/queryTripMonths', { vid }, auth),
  getMonthStats: (auth: XiaomiAuthPayload, vid: string, month: string) =>
    icccCall<Record<string, unknown>>('/trip/queryMonthStats', { vid, month }, auth),
  getDataPage: (auth: XiaomiAuthPayload, vid: string) =>
    icccCall<Record<string, unknown>>('/trip/dataPage', { vid }, auth),
  getTripList: (auth: XiaomiAuthPayload, vid: string, beginDate?: string, direction = 1) =>
    icccCall<Record<string, unknown>[]>(
      '/trip/list',
      { vid, direction, ...(beginDate ? { beginDate } : {}) },
      auth
    ),
  getTripDetail: (auth: XiaomiAuthPayload, tripId: string, vid: string) =>
    icccCall<Record<string, unknown>>('/trip/detail', { tripId, vid }, auth),
  getTripTrack: (auth: XiaomiAuthPayload, tripId: string, vid: string) =>
    icccCall<Record<string, unknown>>('/trip/track', { tripId, vid }, auth),
  getChargeMonths: (auth: XiaomiAuthPayload, vid: string) =>
    icccCall<{ beginYear?: number; endYear?: number; beginMonth?: number; endMonth?: number }>(
      '/data-stats/charging/queryMonths',
      { vid },
      auth
    ),
  getChargeList: (auth: XiaomiAuthPayload, vid: string, beginMonth?: string, direction = 1) =>
    icccCall<Array<{ month?: string; count?: number; totalEnergy?: string; list?: Record<string, unknown>[] }>>(
      '/data-stats/charging/chargeList',
      { vid, direction, ...(beginMonth ? { beginMonth } : {}) },
      auth
    ),
  getParkingSpot: (auth: XiaomiAuthPayload, vid: string) =>
    icccCall<Record<string, unknown>>('/datasync/widget/parking-spot/query', { vid }, auth),
  getRefreshResults: (auth: XiaomiAuthPayload, vid: string) =>
    icccCall<Record<string, unknown>>(
      '/clientbusiness/IcccCarControlService/refreshResults',
      { vid, iids: [...REFRESH_IIDS] },
      auth
    ),
};

export function decodeVid(car: Record<string, unknown> | null | undefined): string {
  if (!car) return '';
  if (car.vid) return String(car.vid);
  if (typeof car.encodeVin === 'string' && car.encodeVin.length > 0) {
    try {
      return Buffer.from(car.encodeVin, 'base64').toString('utf8');
    } catch {
      return '';
    }
  }
  return '';
}

export function formatOccurredOn(raw: unknown): string | null {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number' && raw > 1e11) {
    return new Date(raw + 8 * 3600000).toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  if (/^\d{13}$/.test(s)) {
    return new Date(Number(s) + 8 * 3600000).toISOString().slice(0, 10);
  }
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  if (/^\d{6}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{4}-\d{2}$/.test(s)) return s.slice(0, 7);
  return null;
}

export function extractRecordMeta(
  source: string,
  obj: Record<string, unknown>,
  vid = ''
): { bizKey: string; occurredOn: string | null } {
  const o = obj && typeof obj === 'object' ? obj : {};
  const d = o.data && typeof o.data === 'object' ? (o.data as Record<string, unknown>) : o;
  let bizKey = '';
  let occurredOn: string | null = null;

  switch (source) {
    case 'getUserCarListV3':
      bizKey = decodeVid(o) || String(o.carPlate || o.carName || '');
      break;
    case 'queryTripMonths':
      bizKey = 'catalog';
      break;
    case 'queryMonthStats':
      bizKey = String(o.month || d.month || vid || '');
      occurredOn = formatOccurredOn(bizKey);
      break;
    case 'trip/dataPage':
      bizKey = 'summary';
      break;
    case 'trip/list':
      bizKey = String(o.dayStr || o.tripId || '');
      occurredOn = formatOccurredOn(o.dayStr || o.tripStartTime || o.startTime);
      break;
    case 'trip/detail':
    case 'trip/track':
      bizKey = String(o.tripId || d.tripId || '');
      occurredOn = formatOccurredOn(o.tripStartTime || o.startTime || o.createTime);
      break;
    case 'queryChargeMonths':
      bizKey = 'months';
      break;
    case 'charge/month':
      bizKey = String(o.month || '');
      occurredOn = formatOccurredOn(o.month);
      break;
    case 'charge/record':
      bizKey = String(o.chargeId || `${o.startTime}_${o.energy}`);
      occurredOn = formatOccurredOn(o.startTime);
      break;
    case 'parking-spot':
      bizKey = 'parking';
      break;
    case 'refreshResults':
      bizKey = 'latest';
      break;
    default:
      for (const k of ['tripId', 'chargeId', 'id', 'recordId', 'month', 'date']) {
        if (o[k] != null) {
          bizKey = String(o[k]);
          break;
        }
      }
      occurredOn = formatOccurredOn(o.date || o.startTime || o.day || o.month);
  }

  if (!bizKey) bizKey = `${vid}:${occurredOn || crypto.randomUUID()}`;
  return { bizKey, occurredOn };
}
