import { Hono } from 'hono';
import { asc, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { userAccountPermissions, users } from '../db/schema.js';
import { hashPassword } from '../crypto.js';
import { resolveAuthUser } from '../services/auth.js';

export const userRoutes = new Hono();

async function requireAdmin(c: Parameters<typeof resolveAuthUser>[0]) {
  const user = await resolveAuthUser(c);
  if (!user) return { error: '未登录', status: 401 as const, user: null };
  if (user.role !== 'admin') return { error: '需要管理员权限', status: 403 as const, user: null };
  return { error: null, status: 200 as const, user };
}

userRoutes.get('/', async (c) => {
  const auth = await requireAdmin(c);
  if (auth.error) return c.json({ error: auth.error }, auth.status);

  const [userRows, permRows] = await Promise.all([
    db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(asc(users.id)),
    db.select().from(userAccountPermissions),
  ]);

  const permsByUser = new Map<number, Array<{ accountId: string; accessLevel: string }>>();
  for (const p of permRows) {
    const arr = permsByUser.get(p.userId) || [];
    arr.push({ accountId: p.accountId, accessLevel: p.accessLevel });
    permsByUser.set(p.userId, arr);
  }

  return c.json({
    users: userRows.map((u) => ({
      ...u,
      accountIds: (permsByUser.get(u.id) || []).map((x) => x.accountId),
      permissions: permsByUser.get(u.id) || [],
    })),
  });
});

userRoutes.post('/', async (c) => {
  const auth = await requireAdmin(c);
  if (auth.error) return c.json({ error: auth.error }, auth.status);

  const body = await c.req.json().catch(() => ({}));
  const username = String(body.username || '').trim();
  const displayName = String(body.displayName || username).trim();
  const password = String(body.password || '');
  const role = body.role === 'admin' ? 'admin' : 'viewer';
  const accountIds: string[] = Array.isArray(body.accountIds) ? body.accountIds.map(String) : [];

  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) {
    return c.json({ error: '用户名需为 3~32 位字母、数字或 _.-' }, 400);
  }
  if (password.length < 6) {
    return c.json({ error: '密码长度至少 6 位' }, 400);
  }

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.username, username)).limit(1);
  if (existing) {
    return c.json({ error: '用户名已存在' }, 409);
  }

  const [created] = await db
    .insert(users)
    .values({
      username,
      displayName,
      passwordHash: hashPassword(password),
      role,
      isActive: true,
      tokenVersion: 1,
    })
    .returning({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
    });

  if (role !== 'admin' && accountIds.length > 0) {
    await db
      .insert(userAccountPermissions)
      .values(accountIds.map((accountId) => ({ userId: created.id, accountId, accessLevel: 'read' })))
      .onConflictDoNothing();
  }

  return c.json({ ok: true, user: { ...created, accountIds } }, 201);
});

userRoutes.patch('/:id', async (c) => {
  const auth = await requireAdmin(c);
  if (auth.error || !auth.user) return c.json({ error: auth.error }, auth.status);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: '无效用户 ID' }, 400);

  const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!target) return c.json({ error: '用户不存在' }, 404);

  const body = await c.req.json().catch(() => ({}));
  const nextRole = body.role !== undefined ? (body.role === 'admin' ? 'admin' : 'viewer') : target.role;
  const nextActive = body.isActive !== undefined ? Boolean(body.isActive) : target.isActive;

  if (target.id === auth.user.id && (nextRole !== 'admin' || !nextActive)) {
    return c.json({ error: '不能降级或禁用当前登录的管理员账号' }, 400);
  }

  const updates: Record<string, unknown> = {
    displayName: body.displayName != null ? String(body.displayName).trim() || target.displayName : target.displayName,
    role: nextRole,
    isActive: nextActive,
    updatedAt: new Date(),
  };

  if (body.password && String(body.password).length > 0) {
    if (String(body.password).length < 6) return c.json({ error: '新密码至少 6 位' }, 400);
    updates.passwordHash = hashPassword(String(body.password));
    updates.tokenVersion = target.tokenVersion + 1;
  } else if (!nextActive) {
    updates.tokenVersion = target.tokenVersion + 1;
  }

  await db.update(users).set(updates).where(eq(users.id, id));

  if (Array.isArray(body.accountIds)) {
    await db.delete(userAccountPermissions).where(eq(userAccountPermissions.userId, id));
    const uniqueIds: string[] = [
      ...new Set((body.accountIds as unknown[]).map((x) => String(x)).filter(Boolean)),
    ];
    if (uniqueIds.length > 0) {
      await db
        .insert(userAccountPermissions)
        .values(uniqueIds.map((accountId) => ({ userId: id, accountId, accessLevel: 'read' })))
        .onConflictDoNothing();
    }
  }

  return c.json({ ok: true });
});

userRoutes.delete('/:id', async (c) => {
  const auth = await requireAdmin(c);
  if (auth.error || !auth.user) return c.json({ error: auth.error }, auth.status);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: '无效用户 ID' }, 400);
  if (id === auth.user.id) return c.json({ error: '不能删除当前登录账号' }, 400);

  await db.delete(users).where(eq(users.id, id));
  return c.json({ ok: true });
});
