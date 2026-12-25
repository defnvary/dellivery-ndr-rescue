import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

// This private handoff contains only the deliberately restricted synthetic ops login.
// It must never contain the host verifier, demo TMS bearer, Atlas URI, or evaluator keys.
const file = resolve('private/judge-demo.env');
try {
  const source = parseEnv(readFileSync('.env.ops', 'utf8'));
  const url = URL.parse(source.P3_BASE_URL ?? '');
  const email = source.OPS_DEMO_EMAIL;
  const password = source.OPS_DEMO_PASSWORD;
  if (!url || url.protocol !== 'https:' || url.href !== `${url.origin}/` || !email || !password || password.length < 16) {
    throw new Error('Invalid demo login configuration');
  }
  const keys = { P3_BASE_URL: url.origin, OPS_DEMO_EMAIL: email, OPS_DEMO_PASSWORD: password };
  const data = [
    '# Private judge handoff: synthetic demo operator account only.',
    `# Visit ${url.origin}/ops in a private window and enter the email and password below.`,
    '# No Atlas, Render, repository, or local setup access is needed.',
    '# Open the CUSTOMER_NOT_REACHABLE case; take over, send an in-app reply, then release.',
    '# Use only the synthetic cases. To preserve the walkthrough state, do not book or STOP the shared demo case.',
    ...Object.entries(keys).map(([name, value]) => `${name}=${JSON.stringify(value)}`),
  ].join('\n');
  mkdirSync(resolve('private'), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${data}\n`, { flag: 'wx', mode: 0o600 });
  console.log('Created ignored private/judge-demo.env (0600). Share only through the private judge channel. No credentials printed.');
} catch {
  console.error('Judge handoff was not created: ensure the local demo login is configured and private/judge-demo.env does not already exist. No credentials printed.');
  process.exitCode = 1;
}
