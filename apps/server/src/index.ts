import { serve } from '@hono/node-server';
import { config } from './config.js';
import { ensureSchema, pool, waitForDatabase } from './db/index.js';
import { ensureDefaultAdmin } from './services/auth.js';
import { seedDemoData } from './services/demo.js';
import { startScheduler, stopScheduler } from './sync/scheduler.js';
import { createApp } from './app.js';

async function bootstrap() {
  console.log('[boot] 正在连接 PostgreSQL 数据库...');
  await waitForDatabase();
  await ensureSchema();
  await ensureDefaultAdmin();

  if (config.enableDemoOnBoot) {
    console.log('[boot] ENABLE_DEMO_SEED=true，正在初始化内置演示数据...');
    await seedDemoData(null);
  }

  startScheduler();

  const app = createApp();
  const server = serve(
    {
      fetch: app.fetch,
      port: config.port,
      hostname: config.host,
    },
    (info) => {
      console.log(`[boot] xiaomiev-owner-manager 已启动：http://${info.address}:${info.port}`);
    }
  );

  const shutdown = async (signal: string) => {
    console.log(`[boot] 收到 ${signal} 信号，正在优雅停机...`);
    stopScheduler();
    server.close();
    await pool.end().catch(() => {});
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('[boot] 服务启动失败:', err);
  process.exit(1);
});
