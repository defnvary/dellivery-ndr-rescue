import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { loadConfig } from '../server/src/config.ts';
import { awbSchema, keySchema } from '../server/src/eval-tms.ts';
import { istDay } from '../server/src/reschedule.ts';
import { startServer } from '../server/src/runtime.ts';
import { createTmsClient, TmsError } from '../server/src/tms.ts';

const admin = createTmsClient();

async function checkBrowser(url: string, text: RegExp) {
  if (!process.env.P1_BROWSER_BIN) return;
  const profile = await mkdtemp(join(tmpdir(), 'ndr-p1-browser-'));
  try {
    const { stdout } = await promisify(execFile)(process.env.P1_BROWSER_BIN, [
      '--headless', '--disable-gpu', '--disable-background-networking', '--no-first-run',
      `--user-data-dir=${profile}`, '--dump-dom', '--virtual-time-budget=7000', url,
    ], { timeout: 20_000, maxBuffer: 1024 * 1024 });
    assert.match(stdout, text);
  } finally { await rm(profile, { recursive: true, force: true }); }
}
let step = 'configure local Atlas test runtime';
let app: Awaited<ReturnType<typeof startServer>> | undefined;
try {
  let origin = process.env.P1_SMOKE_URL;
  if (origin) {
    step = 'validate explicitly selected deployed origin';
    const url = new URL(origin);
    assert.equal(url.protocol, 'https:');
    assert.equal(url.href, `${url.origin}/`);
    origin = url.origin;
  } else {
    const config = loadConfig({ NODE_ENV: 'test', MONGODB_URI: process.env.MONGODB_TEST_URI, ENABLE_EVAL_API: 'true',
      TENANT_KEY_ENCRYPTION_KEY: randomBytes(32).toString('base64'), FINGERPRINT_SECRET: randomBytes(32).toString('base64'), EVAL_RETENTION_DAYS: '1' });
    app = await startServer(config, { host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    assert.ok(address && typeof address !== 'string');
    origin = `http://127.0.0.1:${address.port}`;
  }
  const json = async (path: string, body?: object) => {
    const response = await fetch(`${origin}${path}`, { redirect: 'error', signal: AbortSignal.timeout(13_000),
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  };
  step = 'create disposable TMS tenant';
  const tenant = await admin('/v1/sandbox/tenants', { body: { name: `ndr-p1-smoke-${randomUUID()}` } });
  const key = z.object({ api_key: keySchema }).parse(tenant.body).api_key;
  step = 'create synthetic unreachable NDR';
  const freshOptions = { key, idempotencyKey: randomUUID(), body: { reason_code: 'CUSTOMER_NOT_REACHABLE', language: 'en', customer_name: 'Synthetic Probe' } };
  const fresh = await admin('/v1/sandbox/ndr', freshOptions).catch(async error => {
    if (!(error instanceof TmsError) || error.status === null || error.status < 500) throw error;
    await delay(500);
    return admin('/v1/sandbox/ndr', freshOptions);
  });
  const { awb } = z.object({ awb: awbSchema }).parse(fresh.body);
  step = 'POST exact start route and verify opening';
  const start = z.strictObject({ conversation_id: z.string().regex(/^[A-Za-z0-9_-]{43}$/), messages: z.array(z.strictObject({ text: z.string() })).length(1) })
    .parse(await json('/api/eval/conversations', { awb, tms_api_key: key }));
  assert.match(start.messages[0].text, /couldn’t reach/i);
  if (process.env.P1_OPS_SCOPE_CHECK === 'true' && !app) {
    step = 'verify demo credential cannot access the real evaluator conversation';
    const login = await fetch(`${origin}/api/ops/login`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: process.env.OPS_DEMO_EMAIL, password: process.env.OPS_DEMO_PASSWORD }), signal: AbortSignal.timeout(8000) });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    try {
      const noSession = await fetch(`${origin}/api/ops/conversations`, { signal: AbortSignal.timeout(8000) });
      assert.equal(noSession.status, 401);
      const privateCase = await fetch(`${origin}/api/ops/conversations/${start.conversation_id}`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(8000) });
      assert.equal(privateCase.status, 404);
      const listed = await fetch(`${origin}/api/ops/conversations`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(8000) });
      assert.equal(listed.status, 200);
      const rows = z.object({ rows: z.array(z.object({ id: z.string() })) }).parse(await listed.json());
      assert.ok(rows.rows.every(row => row.id !== start.conversation_id));
      console.log('Deployed isolation: no-session inbox 401; synthetic operator inbox excludes evaluator case and its detail returns 404.');
    } finally {
      await fetch(`${origin}/api/ops/logout`, { method: 'POST', headers: { Cookie: cookie, Origin: origin }, signal: AbortSignal.timeout(5000) });
    }
  }
  const chatUrl = `${origin}/#chat=${start.conversation_id}`;
  step = 'verify the opening renders in the customer browser';
  await checkBrowser(chatUrl, /We couldn’t reach you for delivery/);
  const date = new Date(`${istDay(new Date())}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  if (date.getUTCDay() === 0) date.setUTCDate(date.getUTCDate() + 1);
  const day = date.toISOString().slice(0, 10);
  const slot = 'morning';
  step = 'POST exact reply route and verify confirmation';
  const schema = z.strictObject({ messages: z.array(z.strictObject({ text: z.string() })).length(1) });
  let result = schema.parse(await json(`/api/eval/conversations/${start.conversation_id}/messages`, { text: `Please try again ${day} ${slot}.` }));
  for (let i = 0; !result.messages[0].text.includes('scheduled') && i < 3; i++) {
    await delay(900);
    result = schema.parse(await json(`/api/eval/conversations/${start.conversation_id}/messages`, { text: 'retry' }));
  }
  assert.ok(result.messages[0].text.includes(`scheduled for ${day}, ${slot}`));
  step = 'verify customer timeline';
  const chat = z.object({ status: z.literal('booked'), timeline: z.array(z.object({ kind: z.string(), booking: z.object({ date: z.string(), slot: z.string() }).optional() })) })
    .parse(await json(`/api/chat/${start.conversation_id}`));
  const committed = chat.timeline.filter(event => event.kind === 'reattempt_committed');
  assert.equal(committed.length, 1);
  assert.deepEqual(committed[0].booking, { date: day, slot });
  step = 'independent TMS shipment readback';
  const read = () => admin(`/v1/shipments/${encodeURIComponent(awb)}`, { key });
  const shipment = await read().catch(async error => {
    if (!(error instanceof TmsError) || error.status === null || error.status < 500) throw error;
    await delay(500);
    return read();
  });
  const view = z.object({ status: z.literal('REATTEMPT_SCHEDULED'), next_attempt: z.object({ date: z.string(), slot: z.string() }), timeline: z.array(z.object({ event: z.string() })) }).parse(shipment.body);
  assert.deepEqual(view.next_attempt, { date: day, slot });
  assert.equal(view.timeline.filter(item => item.event === 'REATTEMPT_SCHEDULED').length, 1);
  step = 'verify the committed shipment timeline renders in the customer browser';
  await checkBrowser(chatUrl, /Reattempt booked/);
  console.log(`P1 disposable smoke (${app ? 'loopback Atlas test runtime' : 'explicit deployed origin'}): judge start and reply 200; ${day} ${slot} IST confirmed; one app timeline commit and one independent TMS schedule event.${process.env.P1_BROWSER_BIN ? ' Browser opening and booked timeline rendered.' : ''}`);
} catch (error) {
  const http = error instanceof TmsError && error.status ? ` (TMS HTTP ${error.status})` : error instanceof Error && /^HTTP \d{3}$/.test(error.message) ? ` (${error.message})` : '';
  console.error(`P1 smoke stopped at ${step}${http}. No tenant, AWB, credential, or payload printed.`);
  process.exitCode = 1;
} finally {
  await app?.close();
}
