import type { Db } from 'mongodb';
import { EvalError, evalConversations, type createEvalService } from './eval-service.ts';
import type { createEvalTms } from './eval-tms.ts';

type Checkpoint = { _id: string; page: number; updatedAt: Date; lastFullScanAt?: Date };

export function demoPoller({ db, scope, key, allow, cap, tms, service, initialPage = 1 }: {
  db: Db; scope: string; key: string; allow: readonly string[]; cap: number; initialPage?: number;
  tms: ReturnType<typeof createEvalTms>; service: ReturnType<typeof createEvalService>;
}) {
  const checkpoints = db.collection<Checkpoint>('demo_poll_checkpoints', { writeConcern: { w: 'majority' } });
  const allowed = new Set(allow);
  const cases = evalConversations(db);
  let busy = false;
  return async function poll() {
    if (busy) return;
    busy = true;
    try {
      const enrolled = () => cases.countDocuments({ scope, kind: 'demo' });
      if (!allowed.size || await enrolled() >= Math.min(cap, allowed.size)) return;
      let page = (await checkpoints.findOne({ _id: scope }))?.page ?? initialPage;
      for (let count = 0; count < 2; count++) {
        const limit = Math.min(cap, allowed.size);
        if (await enrolled() >= limit) return;
        const data = await tms.listOpen(scope, key, page, Date.now() + 3000);
        for (const row of data.data) {
          if (!allowed.has(row.awb) || row.status === 'closed') continue;
          if (await enrolled() >= limit) break;
          try { await service.enrollDemo(row, Date.now() + 5000); }
          catch (error) { if (!(error instanceof EvalError && [404, 410].includes(error.status))) throw error; }
        }
        const instant = new Date();
        const next = data.next_page;
        // Persist only after processing a page. If a request fails, the next tick repeats the same page and dedupes.
        await checkpoints.updateOne({ _id: scope }, { $set: { page: next ?? 1, updatedAt: instant, ...(next === null ? { lastFullScanAt: instant } : {}) } }, { upsert: true });
        if (next === null) return;
        page = next;
      }
    } finally { busy = false; }
  };
}
