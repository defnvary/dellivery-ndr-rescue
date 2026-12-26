import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test } from '@playwright/test';
import { MongoClient } from 'mongodb';
import { loadConfig } from '../server/src/config.ts';
import { evaluatorSecrets } from '../server/src/eval-secrets.ts';
import { evalConversations, suppressionGuards } from '../server/src/eval-service.ts';
import { opsSessions, passwordVerifier } from '../server/src/ops-auth.ts';
import { istDay } from '../server/src/reschedule.ts';
import { startServer } from '../server/src/runtime.ts';
import { createTmsTransport, tmsWindows } from '../server/src/tms.ts';

async function localFixture() {
  const fakeId = randomUUID();
  const key = `fake-demo-${fakeId}`;
  const evalKey = `fake-eval-${fakeId}`;
  const awb = `FAKE-${fakeId}`;
  const evalAwb = `FAKE-EVAL-${fakeId}`;
  const demo = { ndr_id: `fake-ndr-${fakeId}`, awb, status: 'open', reason_code: 'CUSTOMER_NOT_REACHABLE', brand: 'Synthetic Bakery', attempted_at: new Date().toISOString(), customer: { preferred_language: 'en' } };
  const evaluator = { ...demo, ndr_id: `fake-eval-ndr-${fakeId}`, awb: evalAwb };
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>(resolve => listener.close(() => resolve()));
  const origin = `http://127.0.0.1:${port}`;
  const email = 'local-demo@example.test';
  const password = randomBytes(24).toString('base64url');
  const verifier = await passwordVerifier(password);
  const enc = randomBytes(32);
  const fp = randomBytes(32);
  const secrets = evaluatorSecrets(enc, fp);
  const config = loadConfig({ NODE_ENV: 'test', MONGODB_URI: process.env.MONGODB_TEST_URI, ENABLE_EVAL_API: 'true',
    TENANT_KEY_ENCRYPTION_KEY: enc.toString('base64'), FINGERPRINT_SECRET: fp.toString('base64'), TMS_DEMO_API_KEY: key, TMS_DEMO_AWBS: awb,
    APP_ORIGIN: origin, OPS_DEMO_EMAIL: email, OPS_DEMO_PASSWORD_HASH: verifier });
  const arrived = Promise.withResolvers<void>();
  const unblock = Promise.withResolvers<void>();
  let bookings = 0;
  const transport = createTmsTransport(async (request, options) => {
    const url = new URL(String(request));
    assert.equal(url.origin, 'https://d2fx6o52qv8n2b.cloudfront.net');
    const bearer = new Headers(options?.headers).get('authorization');
    const send = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.pathname === '/v1/ndr') {
      if (bearer === `Bearer ${key}` && !url.searchParams.has('awb')) return send(200, { data: [demo], next_page: null });
      if (bearer === `Bearer ${evalKey}` && url.searchParams.get('awb') === evalAwb) return send(200, { data: [evaluator], next_page: null });
      return send(401, {});
    }
    if (url.pathname === `/v1/shipments/${awb}` && bearer === `Bearer ${key}`) return send(200, { awb, status: 'NDR', opted_out: false });
    if (url.pathname === `/v1/shipments/${evalAwb}` && bearer === `Bearer ${evalKey}`) return send(200, { awb: evalAwb, status: 'NDR', opted_out: false });
    if (url.pathname === `/v1/shipments/${awb}/opt-out` && bearer === `Bearer ${key}`) return send(200, { awb, status: 'NDR', opted_out: true });
    if (url.pathname === `/v1/shipments/${awb}/reattempt` && bearer === `Bearer ${key}`) {
      bookings++;
      arrived.resolve();
      await unblock.promise;
      const { date, slot } = JSON.parse(String(options?.body));
      return send(200, { awb, status: 'REATTEMPT_SCHEDULED', next_attempt: { date, slot } });
    }
    return send(404, {});
  });
  const runtime = await startServer(config, { host: '127.0.0.1', port, transport });
  const observer = new MongoClient(config.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  const db = observer.db(config.MONGODB_DB);
  return { origin, email, password, arrived, unblock, bookings: () => bookings, evalAwb, evalKey,
    async close() {
      unblock.resolve();
      try {
        await runtime.close();
        const collections = evalConversations(db);
        const owned = await collections.find({ space: secrets.space }, { projection: { identity: 1 } }).toArray();
        const scopes = [secrets.scope(key), secrets.scope(evalKey)];
        await Promise.all([collections.deleteMany({ space: secrets.space }),
          suppressionGuards(db).deleteMany({ _id: { $in: owned.flatMap(row => row.identity ? [row.identity] : []) } }),
          tmsWindows(db).deleteMany({ _id: { $in: scopes } }), db.collection<{ _id: string }>('demo_poll_checkpoints').deleteOne({ _id: scopes[0] }),
          opsSessions(db).deleteMany({ scope: (await import('node:crypto')).createHash('sha256').update(`ops:v1:${scopes[0]}:${email}:${verifier}`).digest('hex') })]);
      } finally { await observer.close(); }
    },
  };
}

test('fresh browser: operator takeover silences bot, human replies, release restores automation', async ({ browser }) => {
  const deployed = !!process.env.P3_BASE_URL;
  const local = deployed ? undefined : await localFixture();
  const origin = local?.origin ?? process.env.P3_BASE_URL!;
  const email = local?.email ?? process.env.OPS_DEMO_EMAIL;
  const password = local?.password ?? process.env.OPS_DEMO_PASSWORD;
  if (!email || !password) throw new Error('Configure the private P3 browser login in .env.ops.');
  const operator = await browser.newContext();
  const customer = await browser.newContext(); // Isolated incognito-style profiles, no auth cookies shared.
  const page = await operator.newPage();
  const chat = await customer.newPage();
  let heldDemoCase: string | undefined;
  try {
    const unauth = await customer.request.get(`${origin}/api/ops/conversations`);
    expect(unauth.status()).toBe(401);
    const cross = await customer.request.post(`${origin}/api/ops/login`, { headers: { Origin: 'https://not-this-site.invalid' }, data: { email, password: 'synthetic-invalid' } });
    expect(cross.status()).toBe(403);
    await page.goto(`${origin}/ops`);
    await expect(page.getByRole('heading', { name: 'Operator sign-in' })).toBeVisible();
    if (local) {
      const controls = await Promise.all([
        page.getByLabel('Operator email').boundingBox(),
        page.getByLabel('Password').boundingBox(),
        page.getByRole('button', { name: 'Sign in', exact: true }).boundingBox(),
      ]);
      const bottoms = controls.map(box => { assert.ok(box); return box.y + box.height; });
      expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(1);
    }
    await page.getByLabel('Operator email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Demo cohort metrics' })).toBeVisible();
    const cookie = (await operator.cookies()).find(item => item.name === 'ndr_ops');
    expect(cookie && { httpOnly: cookie.httpOnly, sameSite: cookie.sameSite, secure: cookie.secure }).toEqual({ httpOnly: true, sameSite: 'Strict', secure: deployed });
    if (local) {
      const evalStart = await customer.request.post(`${origin}/api/eval/conversations`, { data: { awb: local.evalAwb, tms_api_key: local.evalKey } });
      expect(evalStart.status()).toBe(200);
      const { conversation_id } = await evalStart.json();
      const forbidden = await operator.request.get(`${origin}/api/ops/conversations/${conversation_id}`);
      expect(forbidden.status()).toBe(404);
    }
    await expect.poll(async () => {
      await page.getByRole('button', { name: 'Refresh inbox' }).click();
      return page.getByRole('row').filter({ hasText: 'CUSTOMER_NOT_REACHABLE' }).count();
    }, { timeout: 35_000 }).toBe(1);
    await page.getByLabel('Failure reason').selectOption('CUSTOMER_NOT_REACHABLE');
    await page.getByLabel('Language').selectOption('en');
    if (local) {
      await page.getByRole('combobox', { name: /^Status/ }).selectOption('active');
      await page.getByRole('combobox', { name: /^Brand/ }).selectOption('Synthetic Bakery');
      await page.getByLabel('Case age').selectOption('under_hour');
    }
    const row = page.getByRole('row').filter({ hasText: 'CUSTOMER_NOT_REACHABLE' });
    await row.getByRole('button', { name: /Open case/ }).click();
    await expect(page.getByRole('heading', { name: 'Case detail' })).toBeVisible();
    if (local) {
      const note = await page.getByLabel('Internal note').boundingBox();
      const save = await page.getByRole('button', { name: 'Save note', exact: true }).boundingBox();
      assert.ok(note && save);
      expect(Math.abs(note.y + note.height - save.y - save.height)).toBeLessThanOrEqual(1);
    }
    const href = await page.getByRole('link', { name: 'Open customer chat' }).getAttribute('href');
    if (!href) throw new Error('Missing private chat link');
    const caseId = href.split('=')[1];
    const opsCase = `${origin}/api/ops/conversations/${caseId}`;
    const prior = await operator.request.get(opsCase).then(response => response.json());
    await chat.goto(`${origin}${href}`);
    await expect(chat.getByText(/We couldn’t reach you for delivery/)).toBeVisible();
    await page.getByRole('button', { name: 'Take over', exact: true }).click();
    await expect(page.getByText('Owner: Human')).toBeVisible();
    heldDemoCase = caseId;
    await expect(page.getByRole('listitem').filter({ hasText: 'Human takeover' }).last()).toBeVisible();
    async function customerSend(text: string) {
      await chat.getByLabel('Your reply').fill(text);
      const result = chat.waitForResponse(response => response.url().endsWith('/messages') && response.request().method() === 'POST');
      await chat.getByRole('button', { name: 'Send', exact: true }).click();
      return result;
    }
    const silent = await customerSend('Please try again tomorrow morning.');
    expect(await silent.json()).toEqual({ messages: [] });
    await page.getByRole('button', { name: 'Refresh case' }).click();
    const during = await operator.request.get(opsCase).then(response => response.json());
    expect(during.command).toEqual(prior.command);
    if (local) await expect(page.getByText('No write staged.')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'Please try again tomorrow morning.' }).last()).toBeVisible();
    expect(local?.bookings() ?? 0).toBe(0);
    const human = `Synthetic demo: the delivery desk is here to help (${randomUUID().slice(0, 8)}).`;
    await page.getByLabel('Human reply').fill(human);
    await page.getByRole('button', { name: 'Send human reply' }).click();
    await expect(page.getByText('Human reply sent.')).toBeVisible();
    await chat.getByRole('button', { name: 'Check status' }).click();
    await expect(chat.getByText(human, { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Release to bot' }).click();
    await expect(page.getByText('Owner: Bot')).toBeVisible();
    heldDemoCase = undefined;
    const bot = await customerSend('Please reply in English');
    expect((await bot.json()).messages[0].text).toMatch(prior.command?.state === 'committed'
      ? /scheduled for|accepted/ : /Please tell me one clear next step/);
    expect((await operator.request.get(opsCase).then(response => response.json())).command).toEqual(prior.command);

    if (local) {
      // A stale version and wrong origin cannot write even with a valid operator cookie.
      const path = `${origin}/api/ops/conversations/${caseId}`;
      expect((await operator.request.post(`${path}/takeover`, { headers: { Origin: origin }, data: { version: 0 } })).status()).toBe(409);
      expect((await operator.request.post(`${path}/takeover`, { headers: { Origin: 'https://not-this-site.invalid' }, data: { version: 0 } })).status()).toBe(403);
      // Hold a write after the fake receives it, take over, then deliver the response.
      const day = new Date(`${istDay(new Date())}T00:00:00Z`);
      day.setUTCDate(day.getUTCDate() + (day.getUTCDay() === 6 ? 2 : 1));
      const booking = customer.request.post(`${origin}/api/chat/${caseId}/messages`, { data: { text: `Please try again ${day.toISOString().slice(0, 10)} morning.` } });
      await Promise.race([local.arrived.promise, delay(7000, undefined, { ref: false }).then(() => { throw new Error('Fake did not receive the booking'); })]);
      try {
        const live = await operator.request.get(path).then(response => response.json());
        expect(live.command.state).toBe('in_flight');
        const takeover = await operator.request.post(`${path}/takeover`, { headers: { Origin: origin }, data: { version: live.version } });
        expect(takeover.status()).toBe(200);
        expect((await takeover.json()).command.state).toBe('in_flight');
        await page.getByRole('button', { name: 'Refresh case' }).click();
        await expect(page.getByText('Pending (in flight)', { exact: false })).toBeVisible();
        await expect(page.getByText(/Takeover did not cancel/)).toBeVisible();
      } finally { local.unblock.resolve(); }
      expect(await (await booking).json()).toEqual({ messages: [] });
      const final = await operator.request.get(path).then(response => response.json());
      expect(final.command.state).toBe('committed');
      expect(final.timeline.filter((event: { kind: string }) => event.kind === 'reattempt_committed')).toHaveLength(1);
      expect(local.bookings()).toBe(1);
      const stopped = await customer.request.post(`${origin}/api/chat/${caseId}/messages`, { data: { text: 'Please STOP SMS send karna band kar do.' } });
      expect((await stopped.json()).messages).toHaveLength(1);
      // Opt-out reconciliation can advance the version while a human has an old case tab open; STOP must win in either case.
      const afterStop = await operator.request.post(`${path}/messages`, { headers: { Origin: origin }, data: { version: final.version, text: 'This must not be sent' } });
      expect(afterStop.status()).toBe(409);
      expect(await afterStop.json()).toEqual({ error: 'messages_suppressed' });
      await page.getByRole('button', { name: 'Refresh case' }).click();
      await expect(page.getByText('STOP is active. Human and bot replies are blocked.')).toBeVisible();
      const inbox = await operator.request.get(`${origin}/api/ops/conversations`).then(response => response.json());
      expect(inbox.metrics).toMatchObject({ contacted: 1, resolved: 1, rescued: 1, rescuedPercent: 100 });
    }
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Operator sign-in' })).toBeVisible();
    expect((await operator.request.get(`${origin}/api/ops/conversations`)).status()).toBe(401);
  } finally {
    if (deployed && heldDemoCase) {
      const path = `${origin}/api/ops/conversations/${heldDemoCase}`;
      await operator.request.get(path).then(async response => {
        if (!response.ok()) return;
        const current = await response.json();
        if (current.owner === 'human' && current.status !== 'opted_out') {
          await operator.request.post(`${path}/release`, { headers: { Origin: origin }, data: { version: current.version } });
        }
      }).catch(() => {});
    }
    await Promise.all([operator.close(), customer.close()]);
    await local?.close();
  }
});
