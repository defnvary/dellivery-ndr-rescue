import { once } from 'node:events';
import { resolve } from 'node:path';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './database.ts';

async function main() {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    // loadConfig emits only allowlisted configuration field names.
    console.error(error instanceof Error ? error.message : 'Invalid server config');
    process.exitCode = 1;
    return;
  }
  const database = openDatabase(config.MONGODB_URI, config.MONGODB_DB);
  const app = createApp({ ready: database.ready, assets: resolve(import.meta.dirname, '../../web/dist') });
  const server = app.listen(config.PORT, '0.0.0.0');
  let stopping = false;
  async function shutdown(failed = false) {
    if (stopping) return;
    stopping = true;
    const force = setTimeout(() => process.exit(1), 5_000);
    force.unref();
    try {
      await Promise.all([
        new Promise<void>(done => server.close(() => done())),
        database.close(),
      ]);
      if (failed) process.exitCode = 1;
    } catch {
      console.error('Shutdown failed');
      process.exitCode = 1;
    } finally {
      clearTimeout(force);
    }
  }
  process.once('SIGTERM', () => { void shutdown(); });
  process.once('SIGINT', () => { void shutdown(); });
  try {
    await once(server, 'listening');
    await database.initialize();
    if (!stopping) console.log(`NDR Rescue listening on port ${config.PORT}`);
  } catch {
    if (!stopping) console.error('Startup failed: HTTP listener or database initialization unavailable');
    await shutdown(true);
  }
}

await main().catch(() => {
  console.error('Startup failed: server or database configuration unavailable');
  process.exitCode = 1;
});
