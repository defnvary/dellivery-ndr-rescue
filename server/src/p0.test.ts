import { once } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createTmsClient } from './tms.ts';

const dbUri = 'mongodb+srv://example.mongodb.net';

describe('server config', () => {
  it.each([
    [undefined, 'dellivery_ndr_dev'],
    ['development', 'dellivery_ndr_dev'],
    ['test', 'dellivery_ndr_test'],
    ['production', 'dellivery_ndr_prod'],
  ])('selects the database for %s', (NODE_ENV, MONGODB_DB) => {
    expect(loadConfig({ NODE_ENV, MONGODB_URI: dbUri })).toMatchObject({ PORT: 3000, MONGODB_DB });
    expect(loadConfig({ NODE_ENV, MONGODB_URI: `${dbUri}/${MONGODB_DB}?retryWrites=true`, MONGODB_DB }).MONGODB_DB).toBe(MONGODB_DB);
  });

  it('rejects cross-environment database overrides and URI paths', () => {
    expect(() => loadConfig({ MONGODB_URI: dbUri, MONGODB_DB: 'dellivery_ndr_prod' })).toThrow(/^Invalid server config: MONGODB_DB$/);
    expect(() => loadConfig({ NODE_ENV: 'test', MONGODB_URI: `${dbUri}/dellivery_ndr_prod` })).toThrow(/^Invalid server config: MONGODB_URI$/);
  });

  it.each(['mongodb://localhost:27017', 'mongodb+srv://synthetic-password@mongodb.net.invalid', 'sensitive-url'])('rejects non-Atlas URI without including the value', MONGODB_URI => {
    expect(() => loadConfig({ MONGODB_URI, PORT: '0' })).toThrow(/^Invalid server config: PORT, MONGODB_URI$/);
  });
});

describe('health routes', () => {
  it('separates liveness and readiness, redacts failures, and leaves APIs disabled', async () => {
    const ready = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('private details')).mockResolvedValueOnce(true);
    const server = createApp({ ready }).listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('No TCP listener');
      const get = (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${address.port}${path}`, init);
      const live = await get('/healthz');
      expect(live.status).toBe(200);
      expect(await live.json()).toEqual({ status: 'ok' });
      expect(ready).not.toHaveBeenCalled();
      for (const http of [503, 503, 200]) {
        const response = await get('/readyz');
        expect(response.status).toBe(http);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.json()).toEqual({ status: http === 200 ? 'ready' : 'not_ready' });
      }
      const missing = await get('/api/eval/conversations', { method: 'POST' });
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ error: 'not_found' });
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});

describe('disposable TMS probe client', () => {
  it('blocks external origins, disables redirects and hides upstream errors', async () => {
    const http = vi.fn<typeof fetch>().mockImplementation(async () => new Response('private body', { status: 401 }));
    const request = createTmsClient(http);
    await expect(request('https://elsewhere.invalid/v1/ndr', { key: 'synthetic' })).rejects.toThrow('Invalid TMS path');
    expect(http).not.toHaveBeenCalled();
    await expect(request('/v1/ndr', { key: 'synthetic' })).rejects.toThrow(/^TMS HTTP 401$/);
    expect(http).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ redirect: 'error' }));
  });

  it('caps all attempts by key in a rolling window including failures', async () => {
    let now = 0;
    const http = vi.fn<typeof fetch>().mockImplementation(async () => new Response('', { status: 500 }));
    const request = createTmsClient(http, () => now);
    for (let i = 0; i < 28; i++) await expect(request('/v1/ndr', { key: 'a' })).rejects.toThrow('TMS HTTP 500');
    now = 59_999;
    await expect(request('/v1/ndr', { key: 'a' })).rejects.toThrow('rate budget');
    await expect(request('/v1/ndr', { key: 'b' })).rejects.toThrow('TMS HTTP 500');
    now = 60_000;
    await expect(request('/v1/ndr', { key: 'a' })).rejects.toThrow('TMS HTTP 500');
    expect(http).toHaveBeenCalledTimes(30);
  });
});
