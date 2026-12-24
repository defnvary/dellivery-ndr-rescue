import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { loadConfig } from '../server/src/config.ts';
import { awbSchema, keySchema } from '../server/src/eval-tms.ts';
import { startServer } from '../server/src/runtime.ts';
import { createTmsClient, TmsError } from '../server/src/tms.ts';

const cli = createTmsClient();
let step = 'start Atlas test runtime';
let app: Awaited<ReturnType<typeof startServer>> | undefined;
const pin = z.string().regex(/^\d{6}$/);
const reply = z.strictObject({ messages: z.array(z.strictObject({ text: z.string() })) });
const shipmentDTO = z.object({ status: z.string(), payment_mode: z.string(), payment_link: z.string().nullish(), opted_out: z.boolean(),
  next_attempt: z.unknown(), address: z.object({ line1: z.string(), landmark: z.string().optional(), city: z.string(), pincode: pin }),
  timeline: z.array(z.object({ event: z.string() })) });

async function sandbox(path: string, options?: Parameters<typeof cli>[1]) {
  for (let round = 0; ; round++) {
    try { return (await cli(path, options)).body; }
    catch (error) {
      if (round >= 1 || !(error instanceof TmsError) || !options?.key || (options.body && !options.idempotencyKey) ||
          (error.status !== null && error.status < 500)) throw error;
      await delay(450);
    }
  }
}

try {
  let origin = process.env.P2_SMOKE_URL;
  if (origin) {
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
  async function json(path: string, body?: object) {
    const response = await fetch(`${origin}${path}`, { redirect: 'error', signal: AbortSignal.timeout(13_000),
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data: unknown = await response.json();
    return data;
  }
  step = 'create disposable tenant';
  const { api_key: key } = z.object({ api_key: keySchema }).parse(await sandbox('/v1/sandbox/tenants', { body: { name: `ndr-p2-smoke-${randomUUID()}` } }));
  step = 'discover a serviceable synthetic seed pincode in the disposable feed';
  const feed = z.object({ data: z.array(z.object({ address: z.object({ pincode: pin }) })) }).parse(await sandbox('/v1/ndr?status=open&page=1&per_page=5', { key }));
  let validPin: string | undefined;
  for (const pincode of new Set(feed.data.map(row => row.address.pincode))) {
    const flags = z.object({ valid: z.boolean(), serviceable: z.boolean() }).parse(await sandbox(`/v1/pincodes/${pincode}`, { key }));
    if (flags.valid && flags.serviceable) { validPin = pincode; break; }
  }
  assert.ok(validPin);
  const unknownFlag = z.object({ serviceable: z.literal(false) }).parse(await sandbox('/v1/pincodes/000000', { key }));
  assert.equal(unknownFlag.serviceable, false);
  async function start(reason_code: string) {
    const row = z.object({ awb: awbSchema }).parse(await sandbox('/v1/sandbox/ndr', { key, idempotencyKey: randomUUID(),
      body: { reason_code, language: 'en', customer_name: 'Synthetic Probe' } }));
    const { conversation_id: id } = reply.extend({ conversation_id: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
      .parse(await json('/api/eval/conversations', { awb: row.awb, tms_api_key: key }));
    const read = () => sandbox(`/v1/shipments/${encodeURIComponent(row.awb)}`, { key }).then(data => shipmentDTO.parse(data));
    const turn = (text: string) => json(`/api/eval/conversations/${id}/messages`, { text }).then(value => reply.parse(value).messages.map(message => message.text));
    const view = () => json(`/api/chat/${id}`).then(data => z.object({ status: z.string(), timeline: z.array(z.object({ kind: z.string() })) }).parse(data));
    return { read, turn, view };
  }
  const onceEvent = (timeline: { event: string }[], expected: string) => {
    const count = timeline.filter(entry => entry.event === expected).length;
    assert.equal(count, 1);
    return count;
  };
  async function committed(view: Awaited<ReturnType<typeof start>>['view'], event: string) {
    for (let i = 0; i < 10; i++) {
      const snapshot = await view();
      const count = snapshot.timeline.filter(entry => entry.kind === event).length;
      if (count === 1) return;
      await delay(550);
    }
    assert.fail('Expected committed timeline event');
  }

  step = 'reject then correct address pincode and confirm';
  const address = await start('ADDRESS_ISSUE');
  const syntheticAddress = { line1: 'Unit 4 Sample Lane', landmark: 'Synthetic Gate', city: 'Test City', pincode: validPin };
  const beforeAddress = await address.read();
  let result = await address.turn(`${syntheticAddress.line1}; ${syntheticAddress.landmark}; ${syntheticAddress.city}; 000000`);
  if (result[0]?.includes('couldn’t check')) result = await address.turn('000000');
  assert.match(result[0], /isn’t serviceable/);
  assert.equal((await address.view()).timeline.some(event => event.kind === 'address_queued'), false);
  const rejectedAddress = await address.read();
  assert.deepEqual(rejectedAddress.address, beforeAddress.address);
  assert.equal(rejectedAddress.timeline.some(entry => entry.event === 'ADDRESS_UPDATED'), false);
  console.log(JSON.stringify({ negative: 'unserviceable pincode', serviceable: false, appReply: result[0], addressUnchanged: true, addressUpdateEvents: 0 }));
  result = await address.turn(validPin);
  if (result[0]?.includes('couldn’t check')) result = await address.turn(validPin);
  assert.match(result[0], /reply yes/);
  await address.turn('yes');
  await committed(address.view, 'address_committed');
  step = 'independent address shipment GET';
  const afterAddress = await address.read();
  assert.equal(afterAddress.status, 'NDR');
  assert.equal(afterAddress.next_attempt, null);
  assert.deepEqual(afterAddress.address, syntheticAddress);
  console.log(JSON.stringify({ flow: 'address', status: afterAddress.status, addressMatches: true, nextAttempt: null,
    event: 'ADDRESS_UPDATED', count: onceEvent(afterAddress.timeline, 'ADDRESS_UPDATED') }));

  step = 'request prepaid, verify no early command, then give consent';
  const prepaid = await start('COD_NOT_READY');
  assert.match((await prepaid.turn('prepaid'))[0], /reply yes/i);
  assert.equal((await prepaid.view()).timeline.some(event => event.kind === 'prepaid_queued'), false);
  await prepaid.turn('yes');
  await committed(prepaid.view, 'prepaid_committed');
  step = 'independent prepaid shipment GET';
  const afterPrepaid = await prepaid.read();
  assert.equal(afterPrepaid.status, 'NDR');
  assert.equal(afterPrepaid.payment_mode, 'PREPAID_PENDING');
  assert.ok(afterPrepaid.payment_link);
  console.log(JSON.stringify({ flow: 'prepaid', status: afterPrepaid.status, paymentMode: afterPrepaid.payment_mode, paymentLinkPresent: true,
    event: 'PAYMENT_LINK_SENT', count: onceEvent(afterPrepaid.timeline, 'PAYMENT_LINK_SENT') }));

  step = 'confirm not ordered before returning';
  const rto = await start('CUSTOMER_REFUSED');
  assert.match((await rto.turn('not ordered'))[0], /haven’t requested a return/);
  assert.equal((await rto.view()).timeline.some(event => event.kind === 'rto_queued'), false);
  await rto.turn('yes');
  await committed(rto.view, 'rto_committed');
  step = 'independent RTO shipment GET';
  const afterReturn = await rto.read();
  assert.equal(afterReturn.status, 'RTO_CONFIRMED');
  console.log(JSON.stringify({ flow: 'rto', status: afterReturn.status,
    event: 'RTO_CONFIRMED', count: onceEvent(afterReturn.timeline, 'RTO_CONFIRMED') }));

  step = 'STOP locally then wait for opt-out reconciliation';
  const stopped = await start('CUSTOMER_NOT_REACHABLE');
  const acknowledgement = await stopped.turn('STOP');
  assert.match(acknowledgement[0], /won’t receive further messages/);
  const suppressedReply = await stopped.turn('tomorrow morning');
  assert.deepEqual(suppressedReply, []);
  assert.deepEqual(await stopped.turn('STOP'), []);
  assert.equal((await stopped.view()).status, 'stopped');
  await committed(stopped.view, 'opt_out_committed');
  step = 'independent opt-out shipment GET';
  const afterStop = await stopped.read();
  assert.equal(afterStop.status, 'NDR');
  assert.equal(afterStop.opted_out, true);
  assert.equal(afterStop.next_attempt, null);
  assert.equal(afterStop.timeline.some(entry => entry.event === 'REATTEMPT_SCHEDULED'), false);
  console.log(JSON.stringify({ negative: 'STOP follow-up', acknowledgement: acknowledgement[0], followUpReply: suppressedReply, repeatStopReply: [], nextAttempt: null }));
  console.log(JSON.stringify({ flow: 'stop', status: afterStop.status, optedOut: afterStop.opted_out, postStopMessages: 0,
    event: 'CUSTOMER_OPTED_OUT', count: onceEvent(afterStop.timeline, 'CUSTOMER_OPTED_OUT') }));
  console.log(`P2 readbacks passed (${app ? 'loopback Express with Atlas test' : 'explicit deployed origin'}; fresh disposable tenant).`);
} catch (error) {
  const code = error instanceof TmsError && error.status ? ` (TMS HTTP ${error.status})` : error instanceof Error && /^HTTP \d{3}$/.test(error.message) ? ` (${error.message})` : '';
  console.error(`P2 smoke stopped at ${step}${code}. No identifiers, payloads, or secrets printed.`);
  process.exitCode = 1;
} finally { await app?.close(); }
