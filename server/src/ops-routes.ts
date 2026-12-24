import express from 'express';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { EvalError, type createEvalService } from './eval-service.ts';
import type { opsAuth } from './ops-auth.ts';
import { opsMetrics } from './ops-metrics.ts';
import { languages } from './policy.ts';

const statuses = ['active', 'needs_ops', 'resolved', 'closed', 'opted_out'] as const;
const filters = z.strictObject({ status: z.enum(statuses).optional(), reason: z.string().max(80).optional(), brand: z.string().max(100).optional(),
  lang: z.enum(languages).optional(), age: z.enum(['under_hour', 'one_to_day', 'over_day']).optional(), window: z.enum(['day', 'week', 'all']).default('all'),
  page: z.string().regex(/^[1-5]$/).transform(Number).prefault('1') });
const loginBody = z.strictObject({ email: z.email().max(160).transform(value => value.toLowerCase()), password: z.string().min(1).max(160) });
const version = z.number().int().min(0).max(1_000_000);
const change = z.strictObject({ version });
const send = change.extend({ text: z.string().trim().min(1).max(600) });
const id = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const json = express.json({ limit: '4kb' });

export function opsRoutes({ service, auth, origin, ready }: { service: ReturnType<typeof createEvalService>; auth: ReturnType<typeof opsAuth>; origin: string; ready: () => boolean }) {
  const router = express.Router({ strict: true, caseSensitive: true });
  let minute = 0;
  let attempts = 0;
  const byPeer = new Map<string, number>();
  router.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    if (!ready()) { res.status(503).json({ error: 'not_ready' }); return; }
    next();
  });
  const sameOrigin: RequestHandler = (req, res, next) => {
    if (req.headers.origin !== origin) { res.status(403).json({ error: 'origin_not_allowed' }); return; }
    next();
  };
  const authenticate: RequestHandler = async (req, res, next) => {
    if (!(await auth.authenticated(req.headers.cookie))) { res.status(401).json({ error: 'authentication_required' }); return; }
    next();
  };

  router.post('/login', sameOrigin, json, async (req, res) => {
    const bucket = Math.floor(Date.now() / 60_000);
    if (bucket !== minute) { minute = bucket; attempts = 0; byPeer.clear(); }
    const peer = req.ip ?? 'unknown';
    const count = byPeer.get(peer) ?? 0;
    if (attempts >= 50 || count >= 10) { res.set('Retry-After', '60').status(429).json({ error: 'login_rate_limited' }); return; }
    attempts++;
    byPeer.set(peer, count + 1);
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'invalid_request' }); return; }
    const result = await auth.login(parsed.data.email, parsed.data.password, req.headers.cookie);
    if (result.busy) { res.set('Retry-After', '1').status(429).json({ error: 'login_rate_limited' }); return; }
    if (!result.token) { res.status(401).json({ error: 'invalid_credentials' }); return; }
    res.cookie(auth.name, result.token, { ...auth.flags, maxAge: auth.maxAge }).json({ authenticated: true });
  });
  router.post('/logout', sameOrigin, async (req, res) => {
    await auth.logout(req.headers.cookie);
    res.clearCookie(auth.name, auth.flags).json({ authenticated: false });
  });
  router.use(authenticate);
  router.get('/conversations', async (req, res) => {
    const parsed = filters.safeParse(req.query);
    if (!parsed.success) { res.status(400).json({ error: 'invalid_filter' }); return; }
    const filter = parsed.data;
    const rows = await service.listOps();
    const after = Date.now() - (filter.window === 'day' ? 86_400_000 : filter.window === 'week' ? 604_800_000 : Infinity);
    const cohort = rows.filter(row => (row.firstContactAt?.getTime() ?? -Infinity) >= after && (!filter.brand || filter.brand === row.brand));
    const metrics = opsMetrics(cohort);
    const list = cohort.filter(row => (!filter.status || row.status === filter.status) && (!filter.reason || row.reason === filter.reason) &&
      (!filter.lang || row.lang === filter.lang) && (!filter.age || (row.ageMinutes !== null &&
        (filter.age === 'under_hour' ? row.ageMinutes < 60 : filter.age === 'one_to_day' ? row.ageMinutes >= 60 && row.ageMinutes < 1440 : row.ageMinutes >= 1440))));
    const pageSize = 10;
    res.json({ rows: list.slice((filter.page - 1) * pageSize, filter.page * pageSize), total: list.length, page: filter.page, pageSize, metrics,
      brands: [...new Set(rows.map(row => row.brand))].sort(), reasons: [...new Set(rows.map(row => row.reason))].sort() });
  });
  router.get('/conversations/:id', async (req, res) => { res.json(await service.opsDetail(id.parse(req.params.id))); });
  for (const action of ['takeover', 'release', 'messages', 'resolve', 'notes'] as const) {
    router.post(`/conversations/:id/${action}`, sameOrigin, json, async (req, res) => {
      const caseId = id.parse(req.params.id);
      const parsed = action === 'messages' || action === 'notes' ? send.parse(req.body) : change.parse(req.body);
      await service.opsUpdate(caseId, action, parsed.version, 'text' in parsed ? parsed.text as string : undefined);
      res.json(await service.opsDetail(caseId));
    });
  }
  const errors: express.ErrorRequestHandler = (error, _req, res, _next) => {
    if (res.headersSent) { res.destroy(); return; }
    if (error instanceof EvalError) { res.status(error.status).json({ error: error.message }); return; }
    if (error?.type === 'entity.too.large') { res.status(413).json({ error: 'request_too_large' }); return; }
    if (error instanceof z.ZodError || error instanceof URIError || error?.type === 'entity.parse.failed') { res.status(400).json({ error: 'invalid_request' }); return; }
    res.status(503).json({ error: 'ops_unavailable' });
  };
  router.use(errors);
  return router;
}
