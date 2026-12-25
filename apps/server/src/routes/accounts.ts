import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db, pool } from '../db/index.js';
import { syncLogs, vehicles, xiaomiAccounts } from '../db/schema.js';
import { config } from '../config.js';
import { decryptJson, encryptJson } from '../crypto.js';
import { getDeviceList, qrInit, qrPoll, refreshAuth, type XiaomiAuthPayload } from '../xiaomi/client.js';
import {
  checkAccountAccess,
  getAccessibleAccountIds,
  resolveAuthUser,
} from '../services/auth.js';
import {
  isAccountSyncing,
  pollAccountStatus,
  syncAccount,
} from '../sync/engine.js';
import { clearDemoData, seedDemoData } from '../services/demo.js';
import { exportAccountBackup, importAccountBackup } from '../services/backup.js';

export const accountRoutes = new Hono();

interface QrSessionEntry {
  lp: string;
  deviceId: string;
  customDeviceProvided: boolean;
  displayName: string;
  rebindAccountId?: string;
  exp: number;
}
const qrSessions = new Map<string, QrSessionEntry>();

function cleanupExpiredQr() {
  const now = Date.now();
  for (const [k, v] of qrSessions.entries()) {
    if (v.exp < now) qrSessions.delete(k);
  }
}

accountRoutes.get('/', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);

  const allowedIds = await getAccessibleAccountIds(user);
  if (allowedIds.length === 0) {
    return c.json({ accounts: [] });
  }

  const [acctRows, vehicleRows, countRes] = await Promise.all([
    db
      .select({
        id: xiaomiAccounts.id,
        displayName: xiaomiAccounts.displayName,
        xiaomiUid: xiaomiAccounts.xiaomiUid,
        deviceId: xiaomiAccounts.deviceId,
        status: xiaomiAccounts.status,
        isDemo: xiaomiAccounts.isDemo,
        syncEnabled: xiaomiAccounts.syncEnabled,
        statusPollMinutes: xiaomiAccounts.statusPollMinutes,
        fullSyncMinutes: xiaomiAccounts.fullSyncMinutes,
        syncCursor: xiaomiAccounts.syncCursor,
        lastSyncAt: xiaomiAccounts.lastSyncAt,
        lastSyncOkAt: xiaomiAccounts.lastSyncOkAt,
        lastStatusPollAt: xiaomiAccounts.lastStatusPollAt,
        lastError: xiaomiAccounts.lastError,
        createdAt: xiaomiAccounts.createdAt,
      })
      .from(xiaomiAccounts)
      .where(inArray(xiaomiAccounts.id, allowedIds))
      .orderBy(asc(xiaomiAccounts.createdAt)),
    db
      .select({
        id: vehicles.id,
        accountId: vehicles.accountId,
        vid: vehicles.vid,
        carName: vehicles.carName,
        carModel: vehicles.carModel,
        carPlate: vehicles.carPlate,
        relationType: vehicles.relationType,
        syncEnabled: vehicles.syncEnabled,
      })
      .from(vehicles)
      .where(inArray(vehicles.accountId, allowedIds))
      .orderBy(asc(vehicles.vid)),
    pool.query<{ account_id: string; n: string }>(
      `SELECT account_id, COUNT(*)::text AS n FROM raw_records WHERE account_id = ANY($1) GROUP BY account_id`,
      [allowedIds]
    ),
  ]);

  const countMap = new Map(countRes.rows.map((r) => [r.account_id, Number(r.n)]));
  const vehMap = new Map<string, typeof vehicleRows>();
  for (const v of vehicleRows) {
    const arr = vehMap.get(v.accountId) || [];
    arr.push(v);
    vehMap.set(v.accountId, arr);
  }

  return c.json({
    accounts: acctRows.map((a) => ({
      ...a,
      syncing: isAccountSyncing(a.id),
      recordCount: countMap.get(a.id) || 0,
      vehicles: vehMap.get(a.id) || [],
    })),
  });
});

// 创建离线/归档占位账号（便于直接导入 xiaomiev-cf 历史备份）
accountRoutes.post('/', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可新增小米账号' }, 403);

  const body = await c.req.json().catch(() => ({}));
  const displayName = String(body.displayName || '').trim() || '离线归档账号';
  const id = crypto.randomUUID();

  await db.insert(xiaomiAccounts).values({
    id,
    displayName,
    status: 'archived',
    isDemo: false,
    syncEnabled: false,
    createdBy: user.id,
  });
  return c.json({ ok: true, id }, 201);
});

// 发起小米扫码登录会话
accountRoutes.post('/qr-init', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可绑定小米账号' }, 403);

  cleanupExpiredQr();
  const body = await c.req.json().catch(() => ({}));
  const customDeviceId = body.deviceId ? String(body.deviceId).trim() : undefined;
  const displayName = String(body.displayName || '').trim() || '我的小米账号';
  const rebindAccountId = body.rebindAccountId ? String(body.rebindAccountId) : undefined;

  const q = await qrInit(customDeviceId);
  const sessionId = crypto.randomUUID();
  qrSessions.set(sessionId, {
    lp: q.lp,
    deviceId: q.deviceId,
    customDeviceProvided: Boolean(customDeviceId),
    displayName,
    rebindAccountId,
    exp: Date.now() + q.timeout * 1000,
  });

  return c.json({
    sessionId,
    qr: q.qr,
    loginUrl: q.loginUrl,
    timeout: q.timeout,
    deviceId: q.deviceId,
  });
});

// 轮询扫码结果并绑定/续期账号
accountRoutes.post('/qr-poll', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可绑定小米账号' }, 403);

  const body = await c.req.json().catch(() => ({}));
  const sessionId = String(body.sessionId || '');
  const session = qrSessions.get(sessionId);
  if (!session || session.exp < Date.now()) {
    qrSessions.delete(sessionId);
    return c.json({ error: '二维码已过期，请刷新重新生成' }, 410);
  }

  const res = await qrPoll(session.lp, session.deviceId);
  if (!res.scanned) {
    return c.json({ scanned: false });
  }

  qrSessions.delete(sessionId);
  const cipher = encryptJson(res.auth, config.appSecret);
  const now = new Date();
  let accountId = session.rebindAccountId || '';

  if (accountId) {
    await db
      .update(xiaomiAccounts)
      .set({
        xiaomiUid: res.auth.userId || null,
        cUserId: res.auth.cUserId || null,
        deviceId: res.auth.deviceId,
        authCipher: cipher,
        status: 'active',
        isDemo: false,
        syncEnabled: true,
        lastError: null,
        updatedAt: now,
      })
      .where(eq(xiaomiAccounts.id, accountId));
  } else {
    accountId = crypto.randomUUID();
    await db.insert(xiaomiAccounts).values({
      id: accountId,
      displayName: session.displayName,
      xiaomiUid: res.auth.userId || null,
      cUserId: res.auth.cUserId || null,
      deviceId: res.auth.deviceId,
      authCipher: cipher,
      status: 'active',
      isDemo: false,
      syncEnabled: true,
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
    });
  }

  // 拉取账号下的真实设备列表，供前端第二步选择当前登录小米汽车 App 的手机 deviceId
  let devices: Awaited<ReturnType<typeof getDeviceList>> = [];
  try {
    devices = await getDeviceList(res.auth);
  } catch (err) {
    console.warn('[qr-poll] 获取设备列表失败:', err instanceof Error ? err.message : err);
  }

  // 仅当用户扫码前已手动指定真实 deviceId 或未获取到设备列表时，才直接启动同步；否则等待用户选定手机设备后再刷新 serviceToken 并同步
  if (session.customDeviceProvided || devices.length === 0) {
    syncAccount(accountId, 'manual').catch((err) => {
      console.warn('[qr-poll] 首次自动同步失败:', err instanceof Error ? err.message : err);
    });
  }

  return c.json({
    scanned: true,
    accountId,
    xiaomiUid: res.auth.userId,
    needsDeviceSelection: !session.customDeviceProvided && devices.length > 0,
    devices,
  });
});

// 获取已有小米账号下的设备列表（使用已保存的 passToken，无需重新扫码）
accountRoutes.get('/:id/devices', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可查询设备列表' }, 403);

  const id = c.req.param('id');
  const [acct] = await db.select().from(xiaomiAccounts).where(eq(xiaomiAccounts.id, id)).limit(1);
  if (!acct) return c.json({ error: '账号不存在' }, 404);
  if (!acct.authCipher || acct.isDemo) return c.json({ error: '该账号未保存有效小米凭据' }, 400);

  const auth = decryptJson<XiaomiAuthPayload>(acct.authCipher, config.appSecret);
  const devices = await getDeviceList(auth);
  return c.json({ currentDeviceId: auth.deviceId, devices });
});

// 为指定小米账号绑定真实手机 deviceId，并基于 passToken 立刻刷新匹配的 serviceToken 后启动同步
accountRoutes.post('/:id/select-device', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可配置设备' }, 403);

  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const nextDeviceId = String(body.deviceId || '').trim();
  if (!nextDeviceId) return c.json({ error: '请输入或选择一个有效的 deviceId' }, 400);

  const [acct] = await db.select().from(xiaomiAccounts).where(eq(xiaomiAccounts.id, id)).limit(1);
  if (!acct) return c.json({ error: '账号不存在' }, 404);
  if (!acct.authCipher || acct.isDemo) return c.json({ error: '该账号未保存有效小米凭据' }, 400);

  const prevAuth = decryptJson<XiaomiAuthPayload>(acct.authCipher, config.appSecret);
  const nextAuthBase: XiaomiAuthPayload = { ...prevAuth, deviceId: nextDeviceId };
  const refreshed = await refreshAuth(nextAuthBase);

  const now = new Date();
  await db
    .update(xiaomiAccounts)
    .set({
      deviceId: nextDeviceId,
      cUserId: refreshed.xiaomiUserId || refreshed.cUserId || acct.cUserId,
      authCipher: encryptJson(refreshed, config.appSecret),
      status: 'active',
      syncEnabled: true,
      lastError: null,
      updatedAt: now,
    })
    .where(eq(xiaomiAccounts.id, id));

  // 使用刚用真实 deviceId 换取的 serviceToken 立刻同步车辆与历史数据
  syncAccount(id, 'manual').catch((err) => {
    console.warn('[select-device] 绑定设备后自动同步失败:', err instanceof Error ? err.message : err);
  });

  return c.json({ ok: true, deviceId: nextDeviceId, message: '设备已绑定并刷新登录态，正在后台同步车辆数据' });
});

// 演示数据生成与清除
accountRoutes.post('/demo/seed', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可生成演示数据' }, 403);

  const res = await seedDemoData(user.id);
  return c.json({ ok: true, ...res });
});

accountRoutes.delete('/demo', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可清理演示数据' }, 403);

  const removed = await clearDemoData();
  return c.json({ ok: true, removed });
});

// 更新账号配置（备注、同步频率、启用状态、车辆同步开关）
accountRoutes.patch('/:id', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可修改账号配置' }, 403);

  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (body.displayName != null) updates.displayName = String(body.displayName).trim();
  if (body.syncEnabled !== undefined) updates.syncEnabled = Boolean(body.syncEnabled);
  if (body.statusPollMinutes !== undefined) {
    updates.statusPollMinutes = Math.max(0, Math.min(1440, Number(body.statusPollMinutes) || 10));
  }
  if (body.fullSyncMinutes !== undefined) {
    updates.fullSyncMinutes = Math.max(15, Math.min(1440, Number(body.fullSyncMinutes) || 60));
  }
  if (body.deviceId !== undefined) updates.deviceId = String(body.deviceId).trim() || null;

  await db.update(xiaomiAccounts).set(updates).where(eq(xiaomiAccounts.id, id));

  if (body.vehicleSync && typeof body.vehicleSync === 'object') {
    const { vid, syncEnabled } = body.vehicleSync as { vid?: string; syncEnabled?: boolean };
    if (vid) {
      await db
        .update(vehicles)
        .set({ syncEnabled: Boolean(syncEnabled), updatedAt: new Date() })
        .where(and(eq(vehicles.accountId, id), eq(vehicles.vid, vid)));
    }
  }

  return c.json({ ok: true });
});

// 手动触发全量/增量同步（异步后台执行，接口即时返回）
accountRoutes.post('/:id/sync', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可触发数据同步' }, 403);

  const id = c.req.param('id');
  const [acct] = await db.select().from(xiaomiAccounts).where(eq(xiaomiAccounts.id, id)).limit(1);
  if (!acct) return c.json({ error: '账号不存在' }, 404);
  if (acct.isDemo) {
    await db
      .update(xiaomiAccounts)
      .set({ lastSyncAt: new Date(), lastSyncOkAt: new Date() })
      .where(eq(xiaomiAccounts.id, id));
    return c.json({ ok: true, message: '演示账号数据已刷新', syncing: false });
  }
  if (acct.status === 'archived' || !acct.authCipher) {
    return c.json({ error: '该账号为归档状态，请先重新扫码绑定' }, 400);
  }
  if (isAccountSyncing(id)) {
    return c.json({ ok: true, message: '同步任务正在运行中', syncing: true });
  }

  syncAccount(id, 'manual').catch((err) => {
    console.warn(`[sync] 手动同步 ${acct.displayName} 失败:`, err instanceof Error ? err.message : err);
  });

  return c.json({ ok: true, message: '已启动后台增量同步', syncing: true });
});

// 快速刷新实时车况
accountRoutes.post('/:id/poll-status', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可刷新车况' }, 403);

  const id = c.req.param('id');
  const [acct] = await db.select().from(xiaomiAccounts).where(eq(xiaomiAccounts.id, id)).limit(1);
  if (!acct) return c.json({ error: '账号不存在' }, 404);
  if (acct.isDemo) return c.json({ ok: true, snapshots: 0, demo: true });

  const res = await pollAccountStatus(id);
  return c.json({ ok: true, ...res });
});

// 解绑凭据但保留历史数据（归档只读模式）
accountRoutes.post('/:id/archive', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可执行归档解绑' }, 403);

  const id = c.req.param('id');
  await db
    .update(xiaomiAccounts)
    .set({
      authCipher: null,
      status: 'archived',
      syncEnabled: false,
      lastError: null,
      updatedAt: new Date(),
    })
    .where(eq(xiaomiAccounts.id, id));

  return c.json({ ok: true });
});

// 彻底删除账号及全部关联数据
accountRoutes.delete('/:id', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可删除账号数据' }, 403);

  const id = c.req.param('id');
  await db.delete(xiaomiAccounts).where(eq(xiaomiAccounts.id, id));
  return c.json({ ok: true });
});

// 同步日志查询
accountRoutes.get('/:id/logs', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  const id = c.req.param('id');
  if (!(await checkAccountAccess(user, id))) return c.json({ error: '无权查看该账号' }, 403);

  const rows = await db
    .select()
    .from(syncLogs)
    .where(eq(syncLogs.accountId, id))
    .orderBy(desc(syncLogs.startedAt))
    .limit(30);

  return c.json({ logs: rows });
});

// 单账号全量 JSON 备份导出（兼容 xiaomiev-cf 格式）
accountRoutes.get('/:id/export', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  const id = c.req.param('id');
  if (!(await checkAccountAccess(user, id))) return c.json({ error: '无权导出该账号' }, 403);

  const backup = await exportAccountBackup(id);
  const filename = `xiaomiev-backup-${id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.json`;
  c.header('Content-Type', 'application/json; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="${filename}"`);
  return c.body(JSON.stringify(backup, null, 2));
});

// 单账号 JSON 备份导入（兼容 xiaomiev-cf 导出的 JSON）
accountRoutes.post('/:id/import', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '仅管理员可导入数据' }, 403);

  const id = c.req.param('id');
  const [acct] = await db.select({ id: xiaomiAccounts.id }).from(xiaomiAccounts).where(eq(xiaomiAccounts.id, id)).limit(1);
  if (!acct) return c.json({ error: '目标账号不存在' }, 404);

  const payload = await c.req.json().catch(() => null);
  if (!payload || typeof payload !== 'object') {
    return c.json({ error: '请上传合法的 JSON 备份文件' }, 400);
  }

  const result = await importAccountBackup(id, payload as { records?: Array<Record<string, unknown>> });
  return c.json({ ok: true, ...result });
});
