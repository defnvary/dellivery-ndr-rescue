import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.ts';
import { evaluatorSecrets } from './eval-secrets.ts';
import { istDay, parseBooking } from './reschedule.ts';
import { parseRetryAfter } from './tms.ts';

const monday = new Date('2026-12-21T04:30:00Z');

describe('P1 confirmed day and slot', () => {
  it('handles IST midnight and dates from today through +3', () => {
    expect(istDay(new Date('2026-12-20T18:29:59Z'))).toBe('2026-12-20');
    expect(istDay(new Date('2026-12-20T18:30:00Z'))).toBe('2026-12-21');
    expect(parseBooking('today morning', monday)).toEqual({ booking: { date: '2026-12-21', slot: 'morning' } });
    expect(parseBooking('Please try again tomorrow morning.', monday)).toEqual({ booking: { date: '2026-12-22', slot: 'morning' } });
    expect(parseBooking('day after tomorrow evening', monday)).toEqual({ booking: { date: '2026-12-23', slot: 'evening' } });
    expect(parseBooking('Thursday afternoon', monday)).toEqual({ booking: { date: '2026-12-24', slot: 'afternoon' } });
    expect(parseBooking('2027-01-01 afternoon', new Date('2026-12-31T10:00:00+05:30'))).toEqual({ booking: { date: '2027-01-01', slot: 'afternoon' } });
  });
  it.each([
    ['Sunday morning', new Date('2026-12-24T19:00:00Z')], ['tomorrow morning', new Date('2026-12-26T04:30:00Z')],
    ['Friday evening', monday], ['2026-02-29 evening', new Date('2026-02-28T01:00:00Z')], ['2026-12-20 afternoon', monday],
    ['tomorrow', monday], ['tomorrow morning or evening', monday], ['don’t try again tomorrow morning', monday],
    ['“tomorrow morning”', monday], ['STOP', monday], ['tomorrow morning but do not book it', monday],
  ])('does not authorize %s', (text, at) => {
    expect(parseBooking(text, at)).toHaveProperty('reply');
  });
});

describe('eval credentials', () => {
  it('defaults off and requires exact flag plus separate 32-byte keys', () => {
    const uri = { MONGODB_URI: 'mongodb+srv://example.mongodb.net/' };
    const encryption = randomBytes(32).toString('base64');
    expect(loadConfig(uri).ENABLE_EVAL_API).toBe(false);
    expect(() => loadConfig({ ...uri, ENABLE_EVAL_API: 'TRUE' })).toThrow('ENABLE_EVAL_API');
    expect(() => loadConfig({ ...uri, ENABLE_EVAL_API: 'true' })).toThrow('TENANT_KEY_ENCRYPTION_KEY');
    expect(() => loadConfig({ ...uri, ENABLE_EVAL_API: 'true', TENANT_KEY_ENCRYPTION_KEY: encryption, FINGERPRINT_SECRET: encryption })).toThrow('FINGERPRINT_SECRET');
    expect(loadConfig({ ...uri, ENABLE_EVAL_API: 'true', TENANT_KEY_ENCRYPTION_KEY: encryption, FINGERPRINT_SECRET: randomBytes(32).toString('base64') }).ENABLE_EVAL_API).toBe(true);
  });
  it('isolates credentials by tenant and conversation, with fresh nonces', () => {
    const cipher = evaluatorSecrets(randomBytes(32), randomBytes(32));
    const key = 'synthetic-evaluator-key';
    const scope = cipher.scope(key);
    const value = cipher.seal(key, scope, 'case1');
    expect(value.nonce).not.toBe(cipher.seal(key, scope, 'case1').nonce);
    expect(cipher.open(value, scope, 'case1')).toBe(key);
    expect(() => cipher.open(value, scope, 'case2')).toThrow();
    expect(() => cipher.open(value, cipher.scope('other'), 'case1')).toThrow();
  });
});

it('uses both Retry-After formats without lowering the upstream delay', () => {
  const now = monday.getTime();
  expect(parseRetryAfter('5', now)).toBe(now + 5000);
  expect(parseRetryAfter(new Date(now + 7000).toUTCString(), now)).toBe(now + 7000);
  expect(parseRetryAfter('nonsense', now)).toBeNull();
});
