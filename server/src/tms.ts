import { createHmac, randomBytes } from 'node:crypto';
import type { Collection, Db } from 'mongodb';

const sandbox = 'https://d2fx6o52qv8n2b.cloudfront.net';
const fingerprintSecret = randomBytes(32);

export class TmsError extends Error {
  readonly status: number | null;
  readonly retryAt: number | null;

  constructor(status: number | null, retryAt: number | null = null) {
    super(status === null ? 'TMS transport or JSON error' : `TMS HTTP ${status}`);
    this.status = status;
    this.retryAt = retryAt;
  }
}

export function parseRetryAfter(value: string | null, now = Date.now()) {
  if (!value) return null;
  const trimmed = value.trim();
  const target = /^\d+$/.test(trimmed) ? now + Number(trimmed) * 1000 : Date.parse(trimmed);
  return Number.isFinite(target) ? Math.max(now, target) : null;
}

export class TmsDispatchCanceled extends Error {}
export type TmsOptions = { key?: string; body?: object; idempotencyKey?: string; timeoutMs?: number; beforeSend?: () => Promise<boolean> };

/** Production always uses the fixed sandbox origin. Overrides are for deterministic tests only. */
export function createTmsTransport(fetcher = fetch, origin = sandbox) {
  return async function request(path: string, { key, body, idempotencyKey, timeoutMs = 2500 }: TmsOptions = {}) {
    const url = new URL(path, origin);
    if (url.origin !== origin || !url.pathname.startsWith('/v1/')) throw new Error('Invalid TMS path');
    try {
      const response = await fetcher(url, {
        method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const status = response.status;
      if (!response.ok) {
        const retryAt = parseRetryAfter(response.headers.get('retry-after'));
        await response.body?.cancel().catch(() => {});
        throw new TmsError(status, retryAt);
      }
      const result: unknown = await response.json();
      return { status, body: result };
    } catch (error) {
      if (error instanceof TmsError) throw error;
      throw new TmsError(null);
    }
  };
}

/** Serial scheduler for the throwaway CLI probe, not used for app traffic. */
export function createTmsClient(fetcher = fetch, now = () => performance.now()) {
  const transmit = createTmsTransport(fetcher);
  const starts = new Map<string, number[]>();
  let inFlight = false;
  return async function request(path: string, options: TmsOptions = {}) {
    if (inFlight) throw new Error('Probe requires serial requests');
    const instant = now();
    for (const [scope, previous] of starts) {
      const active = previous.filter(start => instant - start < 60_000);
      if (active.length) starts.set(scope, active);
      else starts.delete(scope);
    }
    const scope = options.key ? createHmac('sha256', fingerprintSecret).update(options.key).digest('hex') : 'unauthenticated';
    const window = starts.get(scope) ?? [];
    if (window.length >= 28) throw new Error('Probe rate budget exhausted');
    window.push(instant);
    starts.set(scope, window);
    inFlight = true;
    try { return await transmit(path, { timeoutMs: 8000, ...options }); } finally { inFlight = false; }
  };
}

type Window = { _id: string; starts: { id: string; at: Date }[]; expiresAt: Date; blockedUntil?: Date };
export function tmsWindows(db: Db) { return db.collection<Window>('tms_windows', { writeConcern: { w: 'majority' } }); }
export const retryable = (error: unknown) => error instanceof TmsError && (error.status === null || error.status === 429 || error.status >= 500);
export function backoff(attempt: number) { return Math.min(8_000, 350 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 200); }

/** Fail fast rather than enqueue unbounded work. Mongo reserves each start across app restarts. */
export function createTmsLane(windows: Collection<Window>, transport = createTmsTransport()) {
  let inFlight = 0;
  let reads = 0;
  return async function request(scope: string, path: string, options: TmsOptions) {
    const read = !options.body;
    if (inFlight >= 8 || (read && reads >= 6)) throw new TmsError(429, Date.now() + 600);
    inFlight++;
    if (read) reads++;
    try {
      const ticket = randomBytes(12).toString('hex');
      const acquire = () => windows.findOneAndUpdate({ _id: scope }, [{ $set: {
        starts: { $let: {
          vars: { active: { $filter: { input: { $ifNull: ['$starts', []] }, as: 's', cond: { $gt: ['$$s.at', { $subtract: ['$$NOW', 60_000] }] } } } },
          in: { $cond: [{ $and: [{ $lt: [{ $size: '$$active' }, 28] }, { $lte: [{ $ifNull: ['$blockedUntil', '$$NOW'] }, '$$NOW'] }] },
            { $concatArrays: ['$$active', [{ id: ticket, at: '$$NOW' }]] }, '$$active'] },
        } },
        expiresAt: { $max: [{ $add: ['$$NOW', 120_000] }, '$blockedUntil'] },
      } }], { upsert: true, returnDocument: 'after' });
      const permit = await acquire().catch(error => { if (error?.code === 11000) return acquire(); throw error; });
      if (!permit?.starts.some(start => start.id === ticket)) {
        const nextWindow = permit && permit.starts.length >= 28 ? permit.starts[0].at.getTime() + 60_000 : Date.now() + 300;
        throw new TmsError(429, Math.max(permit?.blockedUntil?.getTime() ?? 0, nextWindow));
      }
      try {
        if (options.beforeSend && !(await options.beforeSend())) throw new TmsDispatchCanceled();
        return await transport(path, options);
      } catch (error) {
        if (error instanceof TmsError && error.retryAt !== null) {
          const until = new Date(Math.min(error.retryAt, 8.64e15));
          await windows.updateOne({ _id: scope }, { $max: { blockedUntil: until, expiresAt: until } });
        }
        throw error;
      }
    } finally {
      inFlight--;
      if (read) reads--;
    }
  };
}
