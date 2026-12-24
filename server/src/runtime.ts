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

export async function startServer(config: ReturnType<typeof loadConfig>, options: {
  port?: number; host?: string; transport?: ReturnType<typeof createTmsTransport>;
} = {}) {
  const database = openDatabase(config.MONGODB_URI, config.MONGODB_DB);
  const { db } = database;
  let accepting = false;
  const service = config.ENABLE_EVAL_API ? createEvalService({ db, retentionDays: config.EVAL_RETENTION_DAYS,
    tms: createEvalTms(createTmsLane(tmsWindows(db), options.transport)),
    secrets: evaluatorSecrets(Buffer.from(config.TENANT_KEY_ENCRYPTION_KEY!, 'base64'), Buffer.from(config.FINGERPRINT_SECRET!, 'base64')),
  }) : undefined;
  const app = createApp({ ready: database.ready, assets: resolve(import.meta.dirname, '../../web/dist'),
    api: service ? evalRoutes(service, () => accepting) : undefined });
  const server = app.listen(options.port ?? config.PORT, options.host ?? '0.0.0.0');
  let task: Promise<void> | undefined;
  let interval: NodeJS.Timeout | undefined;
  let redactedAt = 0;
  async function close() {
    accepting = false;
    clearInterval(interval);
    const workers = task;
    try { await Promise.all([new Promise<void>(done => server.close(() => done())), workers]); }
    finally { await database.close(); }
  }
  try {
    await once(server, 'listening');
    await database.initialize(service ? async () => {
      const cases = evalConversations(db);
      await cases.createIndex({ scope: 1, caseHash: 1 }, { unique: true, name: 'unique_eval_case' });
      await cases.createIndex({ 'command.dueAt': 1 }, { sparse: true, name: 'recoverable_eval_command' });
      await cases.createIndex({ expiresAt: 1 }, { name: 'eval_retention' });
      await tmsWindows(db).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'expire_tms_window' });
    } : undefined);
    accepting = true;
    if (service) interval = setInterval(() => {
      if (!accepting || task) return;
      task = (async () => {
        await service.recover();
        if (Date.now() - redactedAt >= 60_000) {
          await service.redactExpired();
          redactedAt = Date.now();
        }
      })().catch(() => { console.error('Eval recovery cycle unavailable'); }).finally(() => { task = undefined; });
    }, 650).unref();
    return { server, close };
  } catch (error) {
    await close();
    throw error;
  }
}
