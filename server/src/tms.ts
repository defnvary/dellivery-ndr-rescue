import { createHmac, randomBytes } from 'node:crypto';

const origin = 'https://d2fx6o52qv8n2b.cloudfront.net';
const fingerprintSecret = randomBytes(32);

export class TmsError extends Error {
  readonly status: number | null;

  constructor(status: number | null) {
    super(status === null ? 'TMS transport or JSON error' : `TMS HTTP ${status}`);
    this.status = status;
  }
}

/** P0 bounded serial scheduler for the offline probe. No automatic write retries. */
export function createTmsClient(fetcher = fetch, now = () => performance.now()) {
  const starts = new Map<string, number[]>();
  let inFlight = false;
  return async function request(path: string, options: { key?: string; body?: object; idempotencyKey?: string } = {}) {
    const url = new URL(path, origin);
    if (url.origin !== origin || !url.pathname.startsWith('/v1/')) throw new Error('Invalid TMS path');
    const key = options.key;
    if (inFlight) throw new Error('Probe requires serial requests');
    const instant = now();
    for (const [scope, previous] of starts) {
      const active = previous.filter(start => instant - start < 60_000);
      if (active.length) starts.set(scope, active);
      else starts.delete(scope);
    }
    const scope = key ? createHmac('sha256', fingerprintSecret).update(key).digest('hex') : 'unauthenticated';
    const window = starts.get(scope) ?? [];
    if (window.length >= 28) throw new Error('Probe rate budget exhausted');
    window.push(instant);
    starts.set(scope, window);
    inFlight = true;
    try {
      const response = await fetcher(url, {
        method: options.body ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
        headers: {
          Accept: 'application/json',
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
          ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
      const status = response.status;
      if (!response.ok) {
        // Error bodies may contain request data. Never include them in errors or logs.
        await response.body?.cancel().catch(() => {});
        throw new TmsError(status);
      }
      const body: unknown = await response.json();
      return { status, body };
    } catch (error) {
      if (error instanceof TmsError) throw error;
      throw new TmsError(null);
    } finally {
      inFlight = false;
    }
  };
}
