import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { loadConfig } from './config.ts';
import { passwordVerifier } from './ops-auth.ts';
import { opsMetrics, type MetricCase } from './ops-metrics.ts';

describe('ops cohort metrics', () => {
  const at = new Date('2026-12-24T10:00:00Z');
  const row = (length: number | null, outcome: string | null, rescued = false): MetricCase => ({
    firstContactAt: at, resolvedAt: length === null ? null : new Date(at.getTime() + length * 60_000), outcome, rescued,
  });
  it('excludes uncontacted, pending, closed and opted-out cases from resolution, not the contacted denominator', () => {
    expect(opsMetrics([row(3, 'address_committed', true), row(24, 'human_resolved'), row(8, 'rto_committed'), row(5, 'prepaid_committed', true),
      row(null, null), row(null, null), row(null, null), { ...row(2, 'reattempt_committed', true), firstContactAt: null }])).toEqual({
      contacted: 7, resolved: 4, rescued: 2, rescuedPercent: 2 * 100 / 7, medianResolveMs: 6.5 * 60_000, rto: 1, human: 1, unresolved: 3,
    });
  });
  it('distinguishes no denominator from zero rescues and computes odd median', () => {
    expect(opsMetrics([])).toMatchObject({ rescuedPercent: null, medianResolveMs: null });
    expect(opsMetrics([row(null, null)])).toMatchObject({ rescuedPercent: 0, medianResolveMs: null });
    expect(opsMetrics([row(4, 'human_resolved')]).medianResolveMs).toBe(240_000);
  });
});

it('requires an opt-in demo scope, salted verifier and explicit safe ops origin', async () => {
  const base = { NODE_ENV: 'production', MONGODB_URI: 'mongodb+srv://example.mongodb.net/', ENABLE_EVAL_API: 'true',
    TENANT_KEY_ENCRYPTION_KEY: randomBytes(32).toString('base64'), FINGERPRINT_SECRET: randomBytes(32).toString('base64'), OPS_DEMO_EMAIL: 'demo@example.test' };
  const verifier = await passwordVerifier('synthetic example, not a login');
  expect(verifier).toMatch(/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
  expect(await passwordVerifier('synthetic example, not a login')).not.toBe(verifier);
  expect(() => loadConfig(base)).toThrow('OPS_DEMO_PASSWORD_HASH');
  expect(() => loadConfig({ ...base, OPS_DEMO_PASSWORD_HASH: verifier, TMS_DEMO_API_KEY: 'synthetic', APP_ORIGIN: 'http://example.test' })).toThrow('APP_ORIGIN');
  expect(loadConfig({ ...base, OPS_DEMO_PASSWORD_HASH: verifier, TMS_DEMO_API_KEY: 'synthetic', APP_ORIGIN: 'https://example.test/' }).APP_ORIGIN).toBe('https://example.test');
});
