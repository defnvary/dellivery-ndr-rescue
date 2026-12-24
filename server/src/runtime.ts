import { once } from 'node:events';
import { resolve } from 'node:path';
import { createApp } from './app.ts';
import type { loadConfig } from './config.ts';
import { openDatabase } from './database.ts';
import { evalRoutes } from './eval-routes.ts';
import { evaluatorSecrets } from './eval-secrets.ts';
import { createEvalService, evalConversations } from './eval-service.ts';
import { createEvalTms } from './eval-tms.ts';
import { createTmsLane, tmsWindows, type createTmsTransport } from './tms.ts';
import { demoPoller } from './demo-poll.ts';
import { opsAuth, opsSessions } from './ops-auth.ts';
import { opsRoutes } from './ops-routes.ts';

export async function startServer(config: ReturnType<typeof loadConfig>, options: {
  port?: number; host?: string; transport?: ReturnType<typeof createTmsTransport>;
} = {}) {
  const database = openDatabase(config.MONGODB_URI, config.MONGODB_DB);
  const { db } = database;
  let accepting = false;
  const secrets = config.ENABLE_EVAL_API ? evaluatorSecrets(Buffer.from(config.TENANT_KEY_ENCRYPTION_KEY!, 'base64'), Buffer.from(config.FINGERPRINT_SECRET!, 'base64')) : undefined;
  const tms = createEvalTms(createTmsLane(tmsWindows(db), options.transport));
  const service = secrets ? createEvalService({ db, retentionDays: config.EVAL_RETENTION_DAYS, tms, secrets, demoKey: config.TMS_DEMO_API_KEY }) : undefined;
  const poll = config.TMS_DEMO_API_KEY && service && secrets ? demoPoller({ db, tms, service, key: config.TMS_DEMO_API_KEY,
    scope: secrets.scope(config.TMS_DEMO_API_KEY), allow: config.TMS_DEMO_AWBS, cap: config.DEMO_ENROLLMENT_LIMIT, initialPage: config.TMS_DEMO_INITIAL_PAGE }) : undefined;
  const auth = secrets && config.OPS_DEMO_EMAIL && config.OPS_DEMO_PASSWORD_HASH && config.TMS_DEMO_API_KEY
    ? opsAuth(db, { email: config.OPS_DEMO_EMAIL, verifier: config.OPS_DEMO_PASSWORD_HASH, secure: config.NODE_ENV === 'production', scope: secrets.scope(config.TMS_DEMO_API_KEY) }) : undefined;
  const ops = service && auth && config.APP_ORIGIN ? opsRoutes({ service, auth, origin: config.APP_ORIGIN, ready: () => accepting }) : undefined;
  const app = createApp({ ready: database.ready, assets: resolve(import.meta.dirname, '../../web/dist'),
    api: service ? evalRoutes(service, () => accepting) : undefined, ops });
  const server = app.listen(options.port ?? config.PORT, options.host ?? '0.0.0.0');
  let task: Promise<void> | undefined;
  let interval: NodeJS.Timeout | undefined;
  let pollInterval: NodeJS.Timeout | undefined;
  let pollTask: Promise<void> | undefined;
  let redactedAt = 0;
  async function close() {
    accepting = false;
    clearInterval(interval);
    clearInterval(pollInterval);
    try { await Promise.all([new Promise<void>(done => server.close(() => done())), task, pollTask]); }
    finally { await database.close(); }
  }
  try {
    await once(server, 'listening');
    await database.initialize(service ? async () => {
      const cases = evalConversations(db);
      await cases.createIndex({ scope: 1, caseHash: 1 }, { unique: true, name: 'unique_eval_case' });
      await cases.createIndex({ 'command.dueAt': 1 }, { sparse: true, name: 'recoverable_eval_command' });
      await cases.createIndex({ expiresAt: 1 }, { name: 'eval_retention' });
      await cases.createIndex({ 'stopCommand.dueAt': 1 }, { sparse: true, name: 'recoverable_stop' });
      await cases.createIndex({ 'job.dueAt': 1 }, { sparse: true, name: 'due_silence_jobs' });
      await cases.createIndex({ space: 1, identity: 1 }, { name: 'shared_customer_guard' });
      await tmsWindows(db).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'expire_tms_window' });
      if (ops) await opsSessions(db).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'expire_ops_session' });
    } : undefined);
    accepting = true;
    if (service) interval = setInterval(() => {
      if (!accepting || task) return;
      task = (async () => {
        await service.recover();
        await service.recoverJobs();
        if (Date.now() - redactedAt >= 60_000) {
          await service.redactExpired();
          redactedAt = Date.now();
        }
      })().catch(() => { console.error('Eval recovery cycle unavailable'); }).finally(() => { task = undefined; });
    }, 650).unref();
    if (poll) {
      const tick = () => {
        if (!accepting || pollTask) return;
        pollTask = poll().catch(() => { console.error('Demo polling cycle unavailable'); }).finally(() => { pollTask = undefined; });
      };
      pollInterval = setInterval(tick, config.TMS_POLL_INTERVAL_SECONDS * 1000).unref();
      tick();
    }
    return { server, close };
  } catch (error) {
    await close();
    throw error;
  }
}
