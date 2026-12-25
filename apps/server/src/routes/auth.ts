import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { users, xiaomiAccounts } from '../db/schema.js';
import { hashPassword, verifyPassword } from '../crypto.js';
import {
  clearSessionCookie,
  issueSessionCookie,
  resolveAuthUser,
} from '../services/auth.js';

export const authRoutes = new Hono();

authRoutes.post('/login', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const username = String(body.username || '').trim();
  const password = String(body.password || '');

  if (!username || !password) {
    return c.json({ error: '请输入用户名和密码' }, 400);
  }

  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.username, username))
    .limit(1);

  if (!row || !row.isActive || !verifyPassword(password, row.passwordHash)) {
    return c.json({ error: '用户名或密码错误' }, 401);
  }

  await db
    .update(users)
    .set({ lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, row.id));

  const authUser = {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: (row.role === 'admin' ? 'admin' : 'viewer') as 'admin' | 'viewer',
    isActive: row.isActive,
    tokenVersion: row.tokenVersion,
  };
  issueSessionCookie(c, authUser);

  return c.json({ ok: true, user: authUser });
});

authRoutes.post('/logout', (c) => {
  clearSessionCookie(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', async (c) => {
  const user = await resolveAuthUser(c);
  const demoRows = await db
    .select({ id: xiaomiAccounts.id })
    .from(xiaomiAccounts)
    .where(eq(xiaomiAccounts.isDemo, true))
    .limit(1);

  if (!user) {
    return c.json({ authenticated: false, user: null, hasDemoData: demoRows.length > 0 });
  }
  return c.json({
    authenticated: true,
    user,
    hasDemoData: demoRows.length > 0,
  });
});

authRoutes.post('/password', async (c) => {
  const user = await resolveAuthUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);

  const body = await c.req.json().catch(() => ({}));
  const oldPassword = String(body.oldPassword || '');
  const newPassword = String(body.newPassword || '');
  const newDisplayName = body.displayName != null ? String(body.displayName).trim() : undefined;

  if (newPassword.length < 6) {
    return c.json({ error: '新密码长度至少为 6 位' }, 400);
  }

  const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
  if (!row || !verifyPassword(oldPassword, row.passwordHash)) {
    return c.json({ error: '当前密码不正确' }, 401);
  }

  const nextVersion = row.tokenVersion + 1;
  await db
    .update(users)
    .set({
      passwordHash: hashPassword(newPassword),
      displayName: newDisplayName || row.displayName,
      tokenVersion: nextVersion,
      updatedAt: new Date(),
    })
    .where(eq(users.id, user.id));

  issueSessionCookie(c, {
    ...user,
    displayName: newDisplayName || user.displayName,
    tokenVersion: nextVersion,
  });

  return c.json({ ok: true });
});
