import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { db, pool } from '../db/index.js';
import { vehicles } from '../db/schema.js';
import { checkAccountAccess, getAccessibleAccountIds, resolveAuthUser } from '../services/auth.js';
import { getGeoData, getStatusHistory, getTripExtremes, getVehicleViews } from '../services/views.js';

export const dataRoutes = new Hono();

async function resolveTargetAccountAndVid(
  c: Parameters<typeof resolveAuthUser>[0]
): Promise<
  | { error: string; status: 401 | 403 | 404; accountId?: undefined; vid?: undefined }
  | { error: null; status: 200; accountId: string; vid: string }
> {
  const user = await resolveAuthUser(c);
  if (!user) return { error: '未登录', status: 401 };

  let accountId = (c.req.query('accountId') || '').trim();
  if (!accountId) {
    const allowed = await getAccessibleAccountIds(user);
    if (!allowed.length) return { error: '暂无可访问的小米账号', status: 404 };
    accountId = allowed[0];
  } else {
    const ok = await checkAccountAccess(user, accountId);
    if (!ok) return { error: '无权访问该小米账号数据', status: 403 };
  }

  let vid = (c.req.query('vid') || '').trim();
  if (!vid) {
    const [firstVeh] = await db
      .select({ vid: vehicles.vid })
      .from(vehicles)
      .where(eq(vehicles.accountId, accountId))
      .limit(1);
    vid = firstVeh?.vid || '';
  }

  return { error: null, status: 200, accountId, vid };
}

dataRoutes.get('/views', async (c) => {
  const target = await resolveTargetAccountAndVid(c);
  if (target.error !== null) return c.json({ error: target.error }, target.status);
  const views = await getVehicleViews(target.accountId, target.vid || undefined);
  return c.json(views);
});

dataRoutes.get('/geo', async (c) => {
  const target = await resolveTargetAccountAndVid(c);
  if (target.error !== null) return c.json({ error: target.error }, target.status);
  if (!target.vid) return c.json({ details: [], tracks: [] });
  const tripId = c.req.query('tripId') || undefined;
  const geo = await getGeoData(target.accountId, target.vid, tripId);
  return c.json(geo);
});

dataRoutes.get('/extremes', async (c) => {
  const target = await resolveTargetAccountAndVid(c);
  if (target.error !== null) return c.json({ error: target.error }, target.status);
  if (!target.vid) return c.json({ total: 0, speedMinKm: 10, items: [] });
  const extremes = await getTripExtremes(target.accountId, target.vid);
  return c.json(extremes);
});

dataRoutes.get('/status-history', async (c) => {
  const target = await resolveTargetAccountAndVid(c);
  if (target.error !== null) return c.json({ error: target.error }, target.status);
  if (!target.vid) {
    return c.json({
      eventCounts: { alerts: 0, charging: 0, parked: 0, driving: 0 },
      alerts: [],
      segments: [],
      snapshots: [],
    });
  }
  const limit = Number(c.req.query('limit') || 120);
  const history = await getStatusHistory(target.accountId, target.vid, limit);
  return c.json(history);
});

dataRoutes.get('/records', async (c) => {
  const target = await resolveTargetAccountAndVid(c);
  if (target.error !== null) return c.json({ error: target.error }, target.status);

  const source = (c.req.query('source') || '').trim();
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') || 50)));
  const offset = Math.max(0, Number(c.req.query('offset') || 0));

  const whereParts = ['account_id = $1'];
  const params: unknown[] = [target.accountId];
  if (target.vid) {
    params.push(target.vid);
    whereParts.push(`vid = $${params.length}`);
  }
  if (source) {
    params.push(source);
    whereParts.push(`source = $${params.length}`);
  }
  const whereSql = whereParts.join(' AND ');

  const [rowsRes, countRes] = await Promise.all([
    pool.query(
      `SELECT id, source, biz_key, vid, occurred_on, raw_json, first_seen, updated_at
       FROM raw_records WHERE ${whereSql}
       ORDER BY id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    ),
    pool.query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM raw_records WHERE ${whereSql}`, params),
  ]);

  return c.json({
    total: Number(countRes.rows[0]?.n || 0),
    rows: rowsRes.rows,
  });
});
