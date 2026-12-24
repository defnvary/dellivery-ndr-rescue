import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { awbSchema, keySchema } from '../server/src/eval-tms.ts';
import { passwordVerifier } from '../server/src/ops-auth.ts';
import { createTmsClient, TmsError } from '../server/src/tms.ts';

const target = process.argv[2];
const file = '.env.ops';
const origin = target ? URL.parse(target) : null;
if (!origin || origin.protocol !== 'https:' || origin.href !== `${origin.origin}/` || existsSync(file)) {
  console.error('Give an HTTPS app origin with no path; .env.ops must not already exist. Nothing provisioned.');
  process.exit(1);
}
const client = createTmsClient();
let step = 'create disposable tenant';
try {
  const { body } = await client('/v1/sandbox/tenants', { body: { name: `ndr-p3-demo-${randomUUID()}` } });
  const key = z.object({ api_key: keySchema }).parse(body).api_key;
  async function request(path: string, options: Parameters<typeof client>[1]) {
    try { return await client(path, options); }
    catch (error) {
      if (!(error instanceof TmsError) || (error.status !== null && error.status < 500) || (options?.body && !options.idempotencyKey)) throw error;
      await delay(500);
      return client(path, options);
    }
  }
  step = 'create two new synthetic shipments';
  const awbs: string[] = [];
  for (const reason_code of ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE']) {
    const result = await request('/v1/sandbox/ndr', { key, idempotencyKey: randomUUID(), body: { reason_code, language: 'en', customer_name: 'Synthetic Demo' } });
    awbs.push(z.object({ awb: awbSchema }).parse(result.body).awb);
  }
  step = 'verify a starting page for the new synthetic cohort';
  const schema = z.object({ total: z.number().int().positive(), data: z.array(z.object({ awb: awbSchema })) });
  const feed = async (page: number) => schema.parse((await request(`/v1/ndr?status=open&page=${page}&per_page=50`, { key })).body);
  const first = await feed(1);
  const last = Math.ceil(first.total / 50);
  const initialPage = awbs.every(awb => first.data.some(row => row.awb === awb)) ? 1 : last;
  if (initialPage !== 1) {
    const lastRows = await feed(initialPage);
    if (!awbs.every(awb => lastRows.data.some(row => row.awb === awb))) throw new Error('Synthetic cohort not on the expected page');
  }
  step = 'save private provisioning values';
  const password = randomBytes(24).toString('base64url');
  const secrets = { P3_BASE_URL: origin.origin, APP_ORIGIN: origin.origin,
    OPS_DEMO_EMAIL: 'demo-ops@example.test', OPS_DEMO_PASSWORD: password, OPS_DEMO_PASSWORD_HASH: await passwordVerifier(password),
    TMS_DEMO_API_KEY: key, TMS_DEMO_AWBS: awbs.join(','), DEMO_ENROLLMENT_LIMIT: '2', TMS_DEMO_INITIAL_PAGE: String(initialPage) };
  writeFileSync(file, Object.entries(secrets).map(([name, value]) => `${name}=${JSON.stringify(value)}`).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  console.log(`Prepared two disposable synthetic cases (verified feed page ${initialPage}); private settings saved to ignored .env.ops. Nothing deployed.`);
} catch {
  console.error(`Preparation stopped at ${step}. No credentials or payloads printed.`);
  process.exitCode = 1;
}
