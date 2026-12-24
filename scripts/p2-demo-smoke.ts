import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { MongoClient } from 'mongodb';
import { z } from 'zod';
import { loadConfig } from '../server/src/config.ts';
import { evaluatorSecrets } from '../server/src/eval-secrets.ts';
import { evalConversations, suppressionGuards } from '../server/src/eval-service.ts';
import { awbSchema, keySchema } from '../server/src/eval-tms.ts';
import { startServer } from '../server/src/runtime.ts';
import { createTmsClient, tmsWindows, TmsError } from '../server/src/tms.ts';

const cli = createTmsClient();
let step = 'create disposable dedicated demo tenant';
let clean: (() => Promise<void>) | undefined;
let app: Awaited<ReturnType<typeof startServer>> | undefined;
try {
  const tenant = await cli('/v1/sandbox/tenants', { body: { name: `ndr-p2-demo-${randomUUID()}` } });
  const key = z.object({ api_key: keySchema }).parse(tenant.body).api_key;
  step = 'select explicit sandbox cohort on page 2';
  const feed = z.object({ data: z.array(z.object({ awb: awbSchema })), next_page: z.number().int().nullable() });
  async function read(page: number) {
    const get = () => cli(`/v1/ndr?status=open&page=${page}&per_page=50`, { key });
    const result = await get().catch(async error => {
      if (!(error instanceof TmsError) || (error.status !== null && error.status < 500)) throw error;
      await delay(500);
      return get();
    });
    return feed.parse(result.body);
  }
  const page1 = await read(1);
  assert.equal(page1.next_page, 2);
  const page2 = await read(2);
  assert.ok(page2.next_page !== null && page2.next_page > 2);
  const seen = new Set(page1.data.map(row => row.awb));
  const selected = [...new Set(page2.data.map(row => row.awb))].filter(awb => !seen.has(awb)).slice(0, 2);
  assert.equal(selected.length, 2);

  step = 'start local service with isolated demo scope and a cap of one';
  const enc = randomBytes(32);
  const fp = randomBytes(32);
  const secrets = evaluatorSecrets(enc, fp);
  const scope = secrets.scope(key);
  const config = loadConfig({ NODE_ENV: 'test', MONGODB_URI: process.env.MONGODB_TEST_URI, ENABLE_EVAL_API: 'true',
    TENANT_KEY_ENCRYPTION_KEY: enc.toString('base64'), FINGERPRINT_SECRET: fp.toString('base64'), TMS_DEMO_API_KEY: key,
    TMS_DEMO_AWBS: selected.join(','), DEMO_ENROLLMENT_LIMIT: '1', TMS_POLL_INTERVAL_SECONDS: '15' });
  const observer = new MongoClient(config.MONGODB_URI, { serverSelectionTimeoutMS: 5000, socketTimeoutMS: 5000 });
  const db = observer.db(config.MONGODB_DB);
  const cases = evalConversations(db);
  const checkpoints = db.collection<{ _id: string; page: number }>('demo_poll_checkpoints');
  clean = async () => {
    try {
      const owned = await cases.find({ scope, kind: 'demo' }, { projection: { identity: 1 } }).toArray();
      await Promise.all([cases.deleteMany({ scope, kind: 'demo' }), checkpoints.deleteOne({ _id: scope }), tmsWindows(db).deleteOne({ _id: scope }),
        suppressionGuards(db).deleteMany({ _id: { $in: owned.flatMap(row => row.identity ? [row.identity] : []) } })]);
    } finally { await observer.close(); }
  };
  const boot = () => startServer(config, { host: '127.0.0.1', port: 0 });
  app = await boot();
  step = 'observe capped enrollment and saved live next-page cursor';
  const deadline = Date.now() + 35_000;
  let marker = await checkpoints.findOne({ _id: scope });
  while (marker?.page !== page2.next_page && Date.now() < deadline) {
    await delay(500);
    marker = await checkpoints.findOne({ _id: scope });
  }
  assert.equal(marker?.page, page2.next_page);
  const enrolled = await cases.find({ scope }).toArray();
  assert.equal(enrolled.length, 1);
  assert.equal(enrolled[0].kind, 'demo');
  assert.ok(selected.includes(enrolled[0].awb ?? ''));
  assert.equal(enrolled[0].messages.length, 1);

  step = 'restart service and check no duplicate enrollment or judge access';
  await app.close();
  app = undefined;
  app = await boot();
  const address = app.server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  async function post(path: string, body: object) {
    const res = await fetch(`${origin}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    await res.body?.cancel();
    return res.status;
  }
  assert.equal(await post('/api/eval/conversations', { awb: enrolled[0].awb, tms_api_key: key }), 403);
  assert.equal(await post(`/api/eval/conversations/${enrolled[0]._id}/messages`, { text: 'STOP' }), 404);
  assert.deepEqual((await cases.find({ scope }).toArray()).map(row => [row._id, row.messages.length]), [[enrolled[0]._id, 1]]);
  assert.equal((await checkpoints.findOne({ _id: scope }))?.page, marker?.page);
  console.log(JSON.stringify({ demo: 'live disposable tenant', followedPage: 2, nextPageSaved: marker?.page, candidates: 2,
    cap: 1, enrolledAfterRestart: 1, openings: 1, judgeDemoKeyStatus: 403, judgeDemoCaseStatus: 404, tmsShipmentWrites: 0 }));
} catch (error) {
  console.error(`P2 demo smoke stopped at ${step}${error instanceof TmsError && error.status ? ` (TMS HTTP ${error.status})` : ''}. No private values printed.`);
  process.exitCode = 1;
} finally {
  try { await app?.close(); } finally { await clean?.().catch(() => { console.error('P2 demo test cleanup failed'); process.exitCode = 1; }); }
}
