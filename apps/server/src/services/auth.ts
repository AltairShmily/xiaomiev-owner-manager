import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { eq, and } from 'drizzle-orm';
import { db } from '../db/index.js';
import { users, userAccountPermissions, xiaomiAccounts } from '../db/schema.js';
import { config } from '../config.js';
import { hashPassword, signSession, verifySession } from '../crypto.js';

export const SESSION_COOKIE = 'xev_session';

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'viewer';
  isActive: boolean;
  tokenVersion: number;
}

export async function ensureDefaultAdmin(): Promise<void> {
  const existing = await db.select({ id: users.id }).from(users).limit(1);
  if (existing.length > 0) return;

  await db.insert(users).values({
    username: config.adminUsername,
    displayName: '系统管理员',
    passwordHash: hashPassword(config.adminPassword),
    role: 'admin',
    isActive: true,
    tokenVersion: 1,
  });
  console.log(`[auth] 已初始化默认管理员账号: ${config.adminUsername}`);
}

export function issueSessionCookie(c: Context, user: AuthUser): void {
  const token = signSession(
    { uid: user.id, role: user.role, v: user.tokenVersion },
    config.appSecret,
    86400 * 7
  );
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'Lax',
    path: '/',
    maxAge: 86400 * 7,
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export async function resolveAuthUser(c: Context): Promise<AuthUser | null> {
  const rawToken = getCookie(c, SESSION_COOKIE);
  const payload = verifySession(rawToken, config.appSecret);
  if (!payload) return null;

  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
      tokenVersion: users.tokenVersion,
    })
    .from(users)
    .where(eq(users.id, payload.uid))
    .limit(1);

  if (!row || !row.isActive) return null;
  if (row.tokenVersion !== payload.v) return null;

  return {
    ...row,
    role: row.role === 'admin' ? 'admin' : 'viewer',
  };
}

export async function getAccessibleAccountIds(user: AuthUser): Promise<string[]> {
  if (user.role === 'admin') {
    const all = await db.select({ id: xiaomiAccounts.id }).from(xiaomiAccounts);
    return all.map((r) => r.id);
  }
  const perms = await db
    .select({ accountId: userAccountPermissions.accountId })
    .from(userAccountPermissions)
    .where(eq(userAccountPermissions.userId, user.id));
  return perms.map((p) => p.accountId);
}

export async function checkAccountAccess(
  user: AuthUser,
  accountId: string,
  requireManage = false
): Promise<boolean> {
  if (user.role === 'admin') return true;
  const [perm] = await db
    .select({ accessLevel: userAccountPermissions.accessLevel })
    .from(userAccountPermissions)
    .where(
      and(
        eq(userAccountPermissions.userId, user.id),
        eq(userAccountPermissions.accountId, accountId)
      )
    )
    .limit(1);
  if (!perm) return false;
  if (requireManage) return perm.accessLevel === 'manage';
  return true;
}
