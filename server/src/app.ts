import express from 'express';
import { join } from 'node:path';
import type { Readiness } from '@dellivery/shared';

export function createApp({ ready, assets, api, ops }: { ready: () => Promise<boolean>; assets?: string; api?: express.Router; ops?: express.Router }) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ status: 'ok' });
  });
  app.get('/readyz', async (_req, res) => {
    const available = await ready().catch(() => false);
    const body: Readiness = { status: available ? 'ready' : 'not_ready' };
    res.set('Cache-Control', 'no-store').status(available ? 200 : 503).json(body);
  });
  if (ops) app.use('/api/ops', ops);
  if (api) app.use('/api', api);
  app.use('/api', (_req, res) => { res.set('Cache-Control', 'no-store').status(404).json({ error: 'not_found' }); });
  if (assets) {
    app.use('/assets', express.static(join(assets, 'assets'), { immutable: true, maxAge: '1y', index: false }));
    app.get(['/', '/ops'], (_req, res, next) => {
      res.set({ 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer' }).sendFile(join(assets, 'index.html'), error => {
        if (error) next(error);
      });
    });
  }
  app.use((_req, res) => { res.status(404).json({ error: 'not_found' }); });
  const onError: express.ErrorRequestHandler = (_error, _req, res, next) => {
    if (res.headersSent) { res.destroy(); return; }
    res.status(500).json({ error: 'internal_error' });
  };
  app.use(onError);
  return app;
}
