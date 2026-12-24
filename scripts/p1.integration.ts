import assert from 'node:assert/strict';
import { fork, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { MongoClient } from 'mongodb';
import { loadConfig } from '../server/src/config.ts';
import { evaluatorSecrets } from '../server/src/eval-secrets.ts';
import { evalConversations, suppressionGuards } from '../server/src/eval-service.ts';
import { istDay } from '../server/src/reschedule.ts';
import { tmsWindows } from '../server/src/tms.ts';

test('judge reschedule: concurrent turns, dropped response and process death replay one Atlas command', { timeout: 65_000 }, async () => {
  const enc = randomBytes(32);
  const fp = randomBytes(32);
  const secrets = evaluatorSecrets(enc, fp);
  const env = { NODE_ENV: 'test', MONGODB_URI: process.env.MONGODB_TEST_URI, ENABLE_EVAL_API: 'true',
    TENANT_KEY_ENCRYPTION_KEY: enc.toString('base64'), FINGERPRINT_SECRET: fp.toString('base64') };
  let config;
  try { config = loadConfig(env); } catch { assert.fail('Set MONGODB_TEST_URI for P1 Atlas integration'); }
  const observer = new MongoClient(config.MONGODB_URI, { serverSelectionTimeoutMS: 5000, socketTimeoutMS: 5000 });
  const db = observer.db(config.MONGODB_DB);
  const cases = evalConversations(db);
  const awb = `SYNTH-${randomUUID()}`;
  const key = `synthetic-${randomUUID()}`;
  const secondKey = `synthetic-other-${randomUUID()}`;
  const scope = secrets.scope(key);
  const calls: { id: string | undefined; raw: string }[] = [];
  const bookings = new Map<string, string>();
  const atFirstPost = Promise.withResolvers<void>();
  const permitDrop = Promise.withResolvers<void>();
  const dropped = Promise.withResolvers<void>();
  let fakeError = false;
  let startsForBearer = 0;
  let child: ChildProcess | undefined;
  let id: string | undefined;
  const fake = createServer(async (req, res) => {
    try {
      const send = (status: number, body: unknown) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      if (req.headers.authorization !== `Bearer ${key}` && req.headers.authorization !== `Bearer ${secondKey}`) {
        send(401, { private: 'not for the client' }); return;
      }
      if (req.headers.authorization === `Bearer ${key}`) startsForBearer++;
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/v1/ndr') {
        const eligible = url.searchParams.get('awb') === awb && req.headers.authorization === `Bearer ${key}`;
        send(200, { data: eligible ? [{ ndr_id: 'synthetic-ndr', awb, status: 'open', reason_code: 'CUSTOMER_NOT_REACHABLE', attempted_at: '2026-12-24T08:00:00Z' }] : [], next_page: null });
      } else if (req.method === 'GET' && url.pathname === `/v1/shipments/${awb}`) {
        send(200, { awb, status: bookings.size ? 'REATTEMPT_SCHEDULED' : 'NDR', opted_out: false });
      } else if (req.method === 'POST' && url.pathname === `/v1/shipments/${awb}/reattempt`) {
        assert.equal(req.headers.authorization, `Bearer ${key}`);
        let raw = '';
        for await (const fragment of req) raw += fragment;
        const header = req.headers['idempotency-key'];
        assert.equal(typeof header, 'string');
        const command = (await cases.findOne({ scope, _id: id }))?.command;
        assert.ok(command);
        assert.equal(command.state, 'in_flight');
        assert.equal(command.idempotencyKey, header);
        assert.equal(JSON.stringify(command.body), raw);
        calls.push({ id: header as string, raw });
        const existing = bookings.get(header as string);
        if (!existing) bookings.set(header as string, raw);
        else assert.equal(existing, raw);
        if (calls.length === 1) {
          atFirstPost.resolve();
          await permitDrop.promise;
          // The fake already committed. Lose the TCP reply and kill the original process before finalization.
          req.socket.destroy();
          child?.kill('SIGKILL');
          dropped.resolve();
        } else {
          const { date, slot } = JSON.parse(raw);
          send(200, { awb, status: 'REATTEMPT_SCHEDULED', next_attempt: { date, slot } });
        }
      } else send(404, {});
    } catch {
      fakeError = true;
      req.socket.destroy();
      atFirstPost.resolve();
      dropped.resolve();
    }
  });
  fake.listen(0, '127.0.0.1');
  await once(fake, 'listening');
  const fakeAddress = fake.address();
  assert.ok(fakeAddress && typeof fakeAddress !== 'string');

  async function boot() {
    const process = fork(new URL('./p1-test-server.ts', import.meta.url), [], {
      env: { ...env, P1_FAKE_ORIGIN: `http://127.0.0.1:${fakeAddress && typeof fakeAddress !== 'string' ? fakeAddress.port : 0}` },
      execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    child = process;
    const port = await Promise.race([
      once(process, 'message').then(([message]) => message),
      once(process, 'exit').then(() => { throw new Error('P1 integration child startup failed'); }),
      delay(15_000, undefined, { ref: false }).then(() => { throw new Error('P1 integration child startup timed out'); }),
    ]);
    return `http://127.0.0.1:${port}`;
  }
  async function post(origin: string, path: string, body: object) {
    const response = await fetch(`${origin}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(12_000) });
    return { status: response.status, body: await response.json() };
  }
  try {
    const origin = await boot();
    const start = '/api/eval/conversations';
    const unauthorized = await post(origin, start, { awb, tms_api_key: 'bad-key' });
    assert.deepEqual(unauthorized, { status: 401, body: { error: 'tms_auth_failed' } });
    assert.equal((await post(origin, start, { awb, tms_api_key: secondKey })).status, 404);
    const [left, right] = await Promise.all([post(origin, start, { awb, tms_api_key: key }), post(origin, start, { awb, tms_api_key: key })]);
    assert.deepEqual(left, right);
    assert.equal(left.status, 200);
    id = left.body.conversation_id as string;
    assert.match(id, /^[A-Za-z0-9_-]{43}$/);
    const saved = await cases.findOne({ _id: id });
    assert.equal(saved?.messages.length, 1);
    assert.ok(!JSON.stringify(saved).includes(key));
    assert.equal(await cases.countDocuments({ scope }), 1);
    const path = `${start}/${id}/messages`;
    const rejectedInput = await post(origin, path, { text: 'Please do not try again tomorrow morning.' });
    assert.equal(rejectedInput.status, 200);
    assert.equal(calls.length, 0);
    const day = new Date(`${istDay(new Date())}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + (day.getUTCDay() === 6 ? 2 : 1));
    const date = day.toISOString().slice(0, 10);
    const text = `Please try again ${date} morning.`;
    const responseBeforeCrash = post(origin, path, { text }).catch(() => null);
    await Promise.race([atFirstPost.promise, delay(6000, undefined, { ref: false }).then(() => { throw new Error('Fake TMS did not receive first write'); })]);
    assert.equal(fakeError, false);
    assert.equal(bookings.size, 1);
    // A distinct concurrent caller cannot supersede the lease or claim success before TMS responds.
    const duplicate = await post(origin, path, { text });
    assert.equal(duplicate.status, 200);
    assert.match(duplicate.body.messages[0].text, /haven’t confirmed/);
    const deceased = child;
    assert.ok(deceased);
    const died = once(deceased, 'exit');
    permitDrop.resolve();
    await dropped.promise;
    await died;
    assert.equal(await responseBeforeCrash, null);
    assert.equal((await cases.findOne({ _id: id }))?.command?.state, 'in_flight');

    const restarted = await boot();
    const deadline = Date.now() + 17_000;
    while ((await cases.findOne({ _id: id }))?.command?.state !== 'committed' && Date.now() < deadline) await delay(400);
    const again = await post(restarted, path, { text });
    assert.equal(again.status, 200);
    assert.deepEqual(again.body, { messages: [{ text: `Your delivery reattempt is scheduled for ${date}, morning (IST).` }] });
    const view = await fetch(`${restarted}/api/chat/${id}`).then(response => response.json());
    assert.equal(view.status, 'booked');
    assert.equal(view.timeline.filter((event: { kind: string }) => event.kind === 'reattempt_committed').length, 1);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], calls[0]);
    assert.equal(bookings.size, 1);
    assert.equal((await tmsWindows(db).findOne({ _id: scope }))?.starts.length, startsForBearer);
    assert.equal(fakeError, false);
  } finally {
    permitDrop.resolve();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGKILL');
      await exited;
    }
    fake.closeAllConnections();
    await new Promise<void>(done => fake.close(() => done()));
    await Promise.allSettled([
      cases.deleteMany({ space: secrets.space }),
      suppressionGuards(db).deleteOne({ _id: secrets.scope(`${scope}:awb:${awb}`) }),
      tmsWindows(db).deleteMany({ _id: { $in: [scope, secrets.scope(secondKey), secrets.scope('bad-key')] } }),
    ]);
    await observer.close();
  }
});
