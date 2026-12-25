const TZ = 'Asia/Shanghai';
const FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function parseTimeMs(v: unknown): number | null {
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

function cstParts(ms: number) {
  const out: Record<string, string> = {};
  for (const p of FMT.formatToParts(new Date(ms))) {
    if (p.type !== 'literal') out[p.type] = p.value;
  }
  return out;
}

export function fmtDateTime(v: unknown): string {
  const ms = parseTimeMs(v);
  if (ms == null) return '—';
  const p = cstParts(ms);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

export function fmtShortDate(v: unknown): string {
  const ms = parseTimeMs(v);
  if (ms == null) return '—';
  const p = cstParts(ms);
  return `${p.month}-${p.day}`;
}

export function fmtDateKey(v: unknown): string {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const ms = parseTimeMs(v);
  if (ms == null) return '';
  const p = cstParts(ms);
  return `${p.year}-${p.month}-${p.day}`;
}

export function fmtWeekday(v: unknown): string {
  const key = fmtDateKey(v);
  if (!key) return '';
  const d = new Date(`${key}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? '' : WEEKDAYS[d.getUTCDay()];
}

export function fmtHM(v: unknown): string {
  const ms = parseTimeMs(v);
  if (ms == null) return '—';
  const p = cstParts(ms);
  return `${p.hour}:${p.minute}`;
}

export function fmtDurationMin(totalMin: number): string {
  if (!Number.isFinite(totalMin) || totalMin <= 0) return '0分钟';
  const h = Math.floor(totalMin / 60);
  const m = Math.round(totalMin % 60);
  if (h <= 0) return `${m}分钟`;
  return m > 0 ? `${h}小时${m}分钟` : `${h}小时`;
}

export function fmtNum(v: unknown, digits = 1): string {
  if (v == null || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(digits) : '—';
}
