import express from 'express';
import type { Response, RequestHandler } from 'express';
import { z } from 'zod';
import { awbSchema, keySchema } from './eval-tms.ts';
import { EvalError, type createEvalService } from './eval-service.ts';
import { isStop } from './policy.ts';
import { TmsError } from './tms.ts';

const startBody = z.strictObject({ awb: awbSchema, tms_api_key: keySchema });
const turnBody = z.strictObject({ text: z.string().trim().min(1).max(600) });
const idSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const bodyParser = express.json({ limit: '4kb' });

function limiter(limit: number): (key: string) => boolean {
  let window = 0;
  const counts = new Map<string, number>();
  return key => {
    const current = Math.floor(Date.now() / 60_000);
    if (current !== window) { window = current; counts.clear(); }
    const count = counts.get(key) ?? 0;
    if (count >= limit || (!count && counts.size >= 4096)) return false;
    counts.set(key, count + 1);
    return true;
  };
}

function sendError(res: Response, error: unknown) {
  if (error instanceof EvalError) { res.status(error.status).json({ error: error.message }); return; }
  if (error instanceof TmsError) {
    if (error.status === 401 || error.status === 403) { res.status(error.status).json({ error: 'tms_auth_failed' }); return; }
    if (error.status === 404) { res.status(404).json({ error: 'ndr_not_found' }); return; }
    if (error.status === 429) {
      const seconds = Math.max(1, Math.ceil(((error.retryAt ?? Date.now()) - Date.now()) / 1000));
      res.set('Retry-After', String(seconds)).status(429).json({ error: 'tms_rate_limited' }); return;
    }
    res.status(503).json({ error: 'tms_unavailable' }); return;
  }
  res.status(503).json({ error: 'conversation_unavailable' });
}

export function evalRoutes(service: ReturnType<typeof createEvalService>, ready: () => boolean) {
  const router = express.Router({ caseSensitive: true, strict: true });
  const ingress = limiter(240);
  const capability = limiter(16);
  const gate: RequestHandler = (req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    if (!ready()) { res.status(503).json({ error: 'not_ready' }); return; }
    // Do not trust caller-supplied forwarding headers.
    if (!ingress(req.ip ?? 'unknown')) { res.status(429).json({ error: 'rate_limited' }); return; }
    next();
  };
  function bounded(work: () => Promise<unknown>, res: Response) {
    // A hard transport deadline is not an agent message; the service reports pending within its soft budget.
    const timer = setTimeout(() => {
      if (!res.headersSent) res.status(503).json({ error: 'request_budget_exhausted' });
    }, 10_000);
    return work().then(result => { if (!res.headersSent) res.json(result); })
      .catch(error => { if (!res.headersSent) sendError(res, error); }).finally(() => clearTimeout(timer));
  }

  router.post('/eval/conversations', gate, bodyParser, async (req, res) => {
    const data = startBody.safeParse(req.body);
    if (!data.success) { res.status(400).json({ error: 'invalid_request' }); return; }
    await bounded(() => service.start(data.data.awb, data.data.tms_api_key), res);
  });
  const readId = (id: unknown, res: Response, stop = false) => {
    const parsed = idSchema.safeParse(id);
    if (!parsed.success) { res.status(404).json({ error: 'conversation_not_found' }); return; }
    if (!stop && !capability(parsed.data)) { res.status(429).json({ error: 'rate_limited' }); return; }
    return parsed.data;
  };
  router.post(['/eval/conversations/:id/messages', '/chat/:id/messages'], gate, bodyParser, async (req, res) => {
    const data = turnBody.safeParse(req.body);
    if (!data.success) { res.status(400).json({ error: 'invalid_request' }); return; }
    const stop = isStop(data.data.text);
    const id = readId(req.params.id, res, stop);
    if (!id) return;
    await bounded(async () => {
      const result = await service.turn(id, data.data.text, req.path.startsWith('/eval/') ? 'eval' : 'chat');
      if (!stop && result.messages.length && !(await service.botMayReply(id))) return { messages: [] };
      return result;
    }, res);
  });
  router.get('/chat/:id', gate, async (req, res) => {
    const id = readId(req.params.id, res);
    if (id) await bounded(() => service.chat(id), res);
  });
  const onError: express.ErrorRequestHandler = (error, _req, res, next) => {
    if (error?.type === 'entity.parse.failed' || error instanceof URIError) { res.status(400).json({ error: 'invalid_request' }); return; }
    if (error?.type === 'entity.too.large') { res.status(413).json({ error: 'request_too_large' }); return; }
    next(error);
  };
  router.use(onError);
  return router;
}
