import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createTmsClient, TmsError } from '../server/src/tms.ts';

// No caller-supplied base URL, tenant, AWB or credential. The bearer lives in this process only.
const request = createTmsClient();
const object = z.record(z.string(), z.unknown());
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const bearer = z.string().min(1).max(1024).regex(/^[\x21-\x7e]+$/);
const datum = (key: string, value: unknown): unknown => {
  if (value === null) return null;
  // Explicitly permit only non-private field values that the probe needs as evidence.
  if (typeof value === 'boolean' && ['valid', 'serviceable', 'ok', 'success', 'opted_out'].includes(key)) return value;
  if (typeof value === 'number' && ['next_page', 'page', 'per_page', 'total'].includes(key)) return value;
  if (typeof value === 'string' && ['status', 'type', 'event', 'action', 'mode'].includes(key) &&
      /^(?:open|closed|ndr|pending|opted_out|rescheduled|reattempt|reattempt_scheduled|address_update|address_updated|payment_mode_changed|prepaid|rto|rto_initiated|rto_requested|rto_marked|return_initiated|ndr\.created|ndr_created|ndr_raised|delivery_failed|opt_out|payment_mode_updated|payment_mode_switched|payment_link_created|payment_link_generated|success|out_for_delivery|in_transit)$/i.test(value)) return value;
  if (Array.isArray(value)) {
    const variants = new Map<string, unknown>();
    for (const item of value) {
      const shape = datum('', item);
      variants.set(JSON.stringify(shape), shape);
      if (variants.size >= 12) break;
    }
    return [...variants.values()];
  }
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([field, content]) => [
      /^[a-z][a-z_]{0,50}$/i.test(field) || ['line1', 'line2'].includes(field) ? field : '<redacted-key>', datum(field, content),
    ]));
  }
  return `<${typeof value}>`;
};

function report(label: string, result: Awaited<ReturnType<typeof request>>) {
  console.log(JSON.stringify({ probe: label, http: result.status, shape: datum('', result.body) }));
}

function getAwb(row: unknown) {
  const data = object.parse(row);
  return identifier.parse(data.awb ?? object.safeParse(data.shipment).data?.awb);
}

function list(body: unknown) {
  const data = object.parse(body);
  return { awbs: z.array(z.unknown()).parse(data.data).map(getAwb), next: z.number().int().positive().nullable().parse(data.next_page) };
}

function assert(condition: unknown) {
  if (!condition) throw new Error('Probe assertion failed');
}

async function main() {
  let step = 'create tenant';
  const run = async (label: string, path: string, options?: Parameters<typeof request>[1]) => {
    step = label;
    let result;
    try {
      result = await request(path, options);
    } catch (error) {
      if (!(error instanceof TmsError) || error.status === null || error.status < 500 ||
          (options?.body && !options.idempotencyKey)) throw error;
      console.log(JSON.stringify({ probe: label, transientHttp: error.status, retry: 'once' }));
      await new Promise(resolve => setTimeout(resolve, 500));
      result = await request(path, options);
    }
    report(label, result);
    return result;
  };
  try {
    const tenant = await run('create tenant', '/v1/sandbox/tenants', { body: { name: `ndr-contract-probe-${randomUUID()}` } });
    const key = bearer.parse(object.parse(tenant.body).api_key);
    const readNdr = (label: string, page: number, awb?: string, status = 'open') => run(label, `/v1/ndr?${new URLSearchParams({ status, page: String(page), per_page: '1', ...(awb ? { awb } : {}) })}`, { key });
    const first = list((await readNdr('open page 1', 1)).body);
    assert(first.next === 2 && first.awbs.length === 1);
    const second = list((await readNdr('open next page', first.next!)).body);
    assert(second.awbs.length === 1 && second.awbs[0] !== first.awbs[0] && second.next !== 2);
    const awb = second.awbs[0];
    const filtered = list((await readNdr('open AWB exact hit', 1, awb)).body);
    assert(filtered.awbs.length === 1 && filtered.awbs[0] === awb && filtered.next === null);
    const absent = list((await readNdr('open AWB miss', 1, `MISSING${randomUUID().replaceAll('-', '')}`)).body);
    assert(absent.awbs.length === 0 && absent.next === null);
    const closed = list((await readNdr('closed filter for open AWB', 1, awb, 'closed')).body);
    assert(closed.awbs.every(value => value === awb) && closed.next === null);
    const shipment = await run('shipment lookup', `/v1/shipments/${awb}`, { key });
    console.log(JSON.stringify({ verified: 'distinct pages; exact AWB hit and miss; null terminal page', closedFilterReturnedOpenAwb: closed.awbs.includes(awb) }));
    if (!process.argv.includes('--actions')) return;

    const seededAddress = object.safeParse(object.parse(shipment.body).address).data;
    const seededPin = z.string().regex(/^\d{6}$/).safeParse(seededAddress?.pincode).data;
    let serviceablePin: string | undefined;
    const samples = [...new Set(['000000', ...(seededPin ? [seededPin] : []), '110001', '560001', '400001'])];
    for (const [index, pin] of samples.entries()) {
      try {
        const result = await run(`pincode sample ${index + 1}`, `/v1/pincodes/${pin}`, { key });
        const pinResult = object.parse(result.body);
        if (pinResult.valid === true && pinResult.serviceable === true) { serviceablePin = pin; break; }
      } catch (error) {
        if (!(error instanceof TmsError)) throw error;
        console.log(JSON.stringify({ probe: step, http: error.status, shape: 'error body not retained' }));
      }
    }
    const rejectedAddress = !serviceablePin;
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const day = new Date(`${date}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + 1);
    if (day.getUTCDay() === 0) day.setUTCDate(day.getUTCDate() + 1);
    const slotDate = day.toISOString().slice(0, 10);
    for (const [action, reason, body] of [
      ['reattempt', 'CUSTOMER_NOT_REACHABLE', { date: slotDate, slot: 'morning', note: 'Synthetic contract probe' }],
      ['address', 'ADDRESS_ISSUE', { line1: 'Unit 1 Test Road', landmark: 'Test Gate', city: 'New Delhi', pincode: serviceablePin ?? '110001' }],
      ['payment-mode', 'COD_NOT_READY', { mode: 'prepaid' }],
      ['rto', 'CUSTOMER_REFUSED', { reason: 'Synthetic contract probe' }],
      ['opt-out', 'CUSTOMER_NOT_REACHABLE', {}],
    ] as const) {
      const fresh = await run(`create fresh NDR for ${action}`, '/v1/sandbox/ndr', {
        key, idempotencyKey: randomUUID(), body: { reason_code: reason, language: 'en', customer_name: 'Synthetic Probe' },
      });
      const freshBody = object.parse(fresh.body);
      const freshAwb = getAwb(freshBody.ndr ?? freshBody);
      const path = `/v1/shipments/${freshAwb}/${action}`;
      const idempotencyKey = randomUUID();
      let result;
      try {
        result = await run(action, path, { key, body, idempotencyKey });
      } catch (error) {
        if (!(error instanceof TmsError)) throw error;
        const expectedRejection = action === 'address' && rejectedAddress && error.status === 422;
        console.log(JSON.stringify({ probe: step, http: error.status, shape: 'error body not retained', expectedRejection }));
        if (!expectedRejection) process.exitCode = 1;
        continue;
      }
      if (action === 'reattempt') {
        const replay = await run('reattempt replay', path, { key, body, idempotencyKey });
        console.log(JSON.stringify({ replaySameStatus: result.status === replay.status, replaySameJsonSerialization: JSON.stringify(result.body) === JSON.stringify(replay.body) }));
      }
      await run(`shipment after ${action}`, `/v1/shipments/${freshAwb}`, { key });
      if (action === 'address') await readNdr('open NDR after address', 1, freshAwb);
    }
  } catch (error) {
    console.error(`Probe stopped at ${step}: ${error instanceof TmsError ? error.message : 'unexpected shape or assertion failure'}`);
    process.exitCode = 1;
  }
}

await main();
