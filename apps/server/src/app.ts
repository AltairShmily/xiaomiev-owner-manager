import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { pool } from './db/index.js';
import { config } from './config.js';
import { authRoutes } from './routes/auth.js';
import { userRoutes } from './routes/users.js';
import { accountRoutes } from './routes/accounts.js';
import { dataRoutes } from './routes/data.js';
import { settingsRoutes } from './routes/settings.js';

export function createApp() {
  const app = new Hono();

  app.onError((err, c) => {
    console.error('[api-error]', err);
    return c.json({ error: err.message || '服务器内部错误' }, 500);
  });

  app.get('/api/health', async (c) => {
    try {
      await pool.query('SELECT 1');
      return c.json({ ok: true, db: 'postgresql', timestamp: new Date().toISOString() });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'db error' }, 503);
    }
  });

  app.route('/api/auth', authRoutes);
  app.route('/api/users', userRoutes);
  app.route('/api/accounts', accountRoutes);
  app.route('/api', dataRoutes);
  app.route('/api', settingsRoutes);

  app.all('/api/*', (c) => c.json({ error: 'API Not Found' }, 404));

  // 托管前端生产构建静态资源 + SPA Fallback
  if (fs.existsSync(config.webDistDir)) {
    const relRoot = path.relative(process.cwd(), config.webDistDir) || '.';
    app.use('/*', serveStatic({ root: relRoot }));
    app.get('*', (c) => {
      const htmlPath = path.join(config.webDistDir, 'index.html');
      if (fs.existsSync(htmlPath)) {
        return c.html(fs.readFileSync(htmlPath, 'utf8'));
      }
      return c.text('Frontend build missing', 404);
    });
  } else {
    app.get('/', (c) =>
      c.text('xiaomiev-owner-manager API server is running. Build apps/web or run Vite dev server.')
    );
  }

  return app;
}
