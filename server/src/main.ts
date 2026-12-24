import { loadConfig } from './config.ts';
import { startServer } from './runtime.ts';

async function main() {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Invalid server config');
    process.exitCode = 1;
    return;
  }
  const runtime = await startServer(config);
  console.log(`NDR Rescue listening on port ${config.PORT}`);
  let stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    const force = setTimeout(() => process.exit(1), 12_000).unref();
    try { await runtime.close(); }
    catch { console.error('Shutdown failed'); process.exitCode = 1; }
    finally { clearTimeout(force); }
  }
  process.once('SIGTERM', () => { void shutdown(); });
  process.once('SIGINT', () => { void shutdown(); });
}

await main().catch(() => {
  console.error('Startup failed: HTTP listener or database initialization unavailable');
  process.exitCode = 1;
});
