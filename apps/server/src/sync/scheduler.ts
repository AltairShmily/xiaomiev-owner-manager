import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { xiaomiAccounts } from '../db/schema.js';
import { isAccountSyncing, pollAccountStatus, syncAccount } from './engine.js';

let timer: NodeJS.Timeout | null = null;

async function tick(): Promise<void> {
  try {
    const activeAccounts = await db
      .select()
      .from(xiaomiAccounts)
      .where(
        and(
          eq(xiaomiAccounts.status, 'active'),
          eq(xiaomiAccounts.isDemo, false),
          eq(xiaomiAccounts.syncEnabled, true)
        )
      );

    const now = Date.now();
    for (const acct of activeAccounts) {
      if (isAccountSyncing(acct.id)) continue;

      const fullIntervalMs = Math.max(15, acct.fullSyncMinutes || 60) * 60 * 1000;
      const lastFull = acct.lastSyncAt ? acct.lastSyncAt.getTime() : 0;
      if (now - lastFull >= fullIntervalMs) {
        syncAccount(acct.id, 'cron').catch((err) => {
          console.warn(`[scheduler] 账号 ${acct.displayName} 定时同步失败:`, err instanceof Error ? err.message : err);
        });
        continue;
      }

      if (acct.statusPollMinutes > 0) {
        const pollIntervalMs = Math.max(5, acct.statusPollMinutes) * 60 * 1000;
        const lastPoll = acct.lastStatusPollAt ? acct.lastStatusPollAt.getTime() : 0;
        if (now - lastPoll >= pollIntervalMs) {
          pollAccountStatus(acct.id).catch((err) => {
            console.warn(`[scheduler] 账号 ${acct.displayName} 车况轮询失败:`, err instanceof Error ? err.message : err);
          });
        }
      }
    }
  } catch (err) {
    console.warn('[scheduler] 调度周期异常:', err instanceof Error ? err.message : err);
  }
}

export function startScheduler(): void {
  if (timer) return;
  timer = setInterval(() => {
    void tick();
  }, 60_000);
  console.log('[scheduler] 多账号后台同步调度器已启动（检查周期 60s）');
}

export function stopScheduler(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
