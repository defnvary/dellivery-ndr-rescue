import { loadConfig } from '../server/src/config.ts';
import { startServer } from '../server/src/runtime.ts';
import { createTmsTransport } from '../server/src/tms.ts';

// Only the integration-test child uses this injection. Never included in the runtime image.
const fake = process.env.P1_FAKE_ORIGIN;
if (process.env.NODE_ENV !== 'test' || !fake || !/^http:\/\/127\.0\.0\.1:\d+$/.test(fake)) {
  throw new Error('Test server requires a loopback-only fake TMS');
}
const runtime = await startServer(loadConfig(process.env), { host: '127.0.0.1', port: 0, transport: createTmsTransport(fetch, fake) });
const address = runtime.server.address();
if (!address || typeof address === 'string') throw new Error('Test listener unavailable');
process.send?.(address.port);
process.once('SIGTERM', () => { void runtime.close().then(() => process.disconnect?.()); });
