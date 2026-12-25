import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { appSettings, chargingTariffs } from '../db/schema.js';
import { config } from '../config.js';
import { checkAccountAccess, resolveAuthUser } from '../services/auth.js';
import { resolveTariff } from '../services/views.js';

export const settingsRoutes = new Hono();

async function getSetting(key: string): Promise<string | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
  return row?.value ?? null;
}

async function setSetting(key: string, value: string): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value, updatedAt: new Date() },
    });
}

settingsRoutes.get('/config', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);

  const [mapEnabled, mapProvider, replayEnabled] = await Promise.all([
    getSetting('map_enabled'),
    getSetting('map_provider'),
    getSetting('replay_enabled'),
  ]);

  return c.json({
    mapEnabled: mapEnabled !== null ? mapEnabled !== '0' : true,
    mapProvider: mapProvider === 'amap' ? 'amap' : 'tiles',
    replayEnabled: replayEnabled === '1',
    amapKeyConfigured: !!config.amapKey,
    amapKey: config.amapKey,
    amapSecurityCode: config.amapSecurityCode,
  });
});

settingsRoutes.post('/settings', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可修改系统设置' }, 403);

  const body = await c.req.json().catch(() => ({}));
  if (body.mapEnabled !== undefined) {
    await setSetting('map_enabled', body.mapEnabled ? '1' : '0');
  }
  if (body.mapProvider !== undefined) {
    await setSetting('map_provider', body.mapProvider === 'amap' ? 'amap' : 'tiles');
  }
  if (body.replayEnabled !== undefined) {
    await setSetting('replay_enabled', body.replayEnabled ? '1' : '0');
  }
  return c.json({ ok: true });
});

settingsRoutes.get('/tariffs', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  const accountId = (c.req.query('accountId') || '').trim();
  if (!accountId) return c.json({ error: '缺少 accountId' }, 400);
  if (!(await checkAccountAccess(user, accountId))) return c.json({ error: '无权查看' }, 403);

  const tariff = await resolveTariff(accountId);
  return c.json({ tariff });
});

settingsRoutes.put('/tariffs/:accountId', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可配置电价方案' }, 403);

  const accountId = c.req.param('accountId');
  const body = await c.req.json().catch(() => ({}));
  const mode = body.mode === 'tou' ? 'tou' : 'fixed';
  const fixedPrice = Math.max(0.01, Number(body.fixedPrice || 0.58));
  const dcFixedPrice = Math.max(0.01, Number(body.dcFixedPrice || 1.35));
  const name = String(body.name || '默认电价方案').trim();
  const touRules = Array.isArray(body.touRules)
    ? body.touRules.map((r: Record<string, unknown>) => ({
        label: String(r.label || '时段'),
        startHour: Math.max(0, Math.min(23, Number(r.startHour ?? 0))),
        endHour: Math.max(0, Math.min(24, Number(r.endHour ?? 24))),
        price: Math.max(0.01, Number(r.price ?? fixedPrice)),
      }))
    : [];

  const [existing] = await db
    .select({ id: chargingTariffs.id })
    .from(chargingTariffs)
    .where(and(eq(chargingTariffs.accountId, accountId), eq(chargingTariffs.isDefault, true)))
    .limit(1);

  if (existing) {
    await db
      .update(chargingTariffs)
      .set({ name, mode, fixedPrice, dcFixedPrice, touRules, updatedAt: new Date() })
      .where(eq(chargingTariffs.id, existing.id));
  } else {
    await db.insert(chargingTariffs).values({
      accountId,
      name,
      mode,
      fixedPrice,
      dcFixedPrice,
      touRules,
      isDefault: true,
    });
  }

  return c.json({ ok: true });
});
