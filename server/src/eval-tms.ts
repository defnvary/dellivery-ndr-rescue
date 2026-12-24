import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { backoff, retryable, TmsError } from './tms.ts';
import type { createTmsLane } from './tms.ts';
import { slots, type Booking } from './reschedule.ts';

export const awbSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const keySchema = z.string().regex(/^[\x21-\x7e]{1,1024}$/);
const ndr = z.object({ ndr_id: z.string().min(1).max(128), awb: awbSchema, status: z.enum(['open', 'closed']),
  reason_code: z.string().max(80), attempted_at: z.string().max(64).refine(value => Number.isFinite(Date.parse(value))) });
const feed = z.object({ data: z.array(ndr).max(50), next_page: z.number().int().positive().nullable() });
const rescheduled = z.object({ awb: awbSchema, status: z.literal('REATTEMPT_SCHEDULED'),
  next_attempt: z.object({ date: z.string(), slot: z.enum(slots) }) });
export type ReattemptBody = Booking & { note: string };

function timeout(deadline: number) {
  const remaining = deadline - Date.now();
  if (remaining < 200) throw new TmsError(null);
  return Math.min(2400, remaining);
}

export function createEvalTms(request: ReturnType<typeof createTmsLane>) {
  return {
    async findNdr(scope: string, awb: string, key: string, deadline: number) {
      const rows: z.infer<typeof ndr>[] = [];
      let page = 1;
      for (let count = 0; count < 4; count++) {
        const path = `/v1/ndr?${new URLSearchParams({ status: 'open', awb, page: String(page), per_page: '50' })}`;
        const get = () => request(scope, path, { key, timeoutMs: timeout(deadline) });
        let result;
        try {
          result = await get();
        } catch (error) {
          if (!retryable(error) || !(error instanceof TmsError)) throw error;
          const wait = Math.max(backoff(1), (error.retryAt ?? 0) - Date.now());
          if (Date.now() + wait + 500 >= deadline) throw error;
          await delay(wait);
          result = await get();
        }
        const parsed = feed.safeParse(result.body);
        if (!parsed.success) throw new TmsError(null);
        rows.push(...parsed.data.data.filter(row => row.awb === awb));
        if (parsed.data.next_page === null) {
          const sorted = rows.sort((a, b) => Date.parse(b.attempted_at) - Date.parse(a.attempted_at) || b.ndr_id.localeCompare(a.ndr_id));
          return sorted.find(row => row.status === 'open') ?? sorted[0];
        }
        if (parsed.data.next_page <= page) throw new TmsError(null);
        page = parsed.data.next_page;
      }
      throw new TmsError(null); // Do not choose the wrong case from a truncated result.
    },
    async eligibleShipment(scope: string, awb: string, key: string, deadline: number) {
      const get = () => request(scope, `/v1/shipments/${encodeURIComponent(awb)}`, { key, timeoutMs: timeout(deadline) });
      let result;
      try { result = await get(); } catch (error) {
        if (!retryable(error) || !(error instanceof TmsError)) throw error;
        const wait = Math.max(backoff(1), (error.retryAt ?? 0) - Date.now());
        if (Date.now() + wait + 500 >= deadline) throw error;
        await delay(wait);
        result = await get();
      }
      const view = z.object({ awb: awbSchema, status: z.string(), opted_out: z.boolean() }).safeParse(result.body);
      if (!view.success || view.data.awb !== awb) throw new TmsError(null);
      return !view.data.opted_out && view.data.status === 'NDR';
    },
    async reattempt(scope: string, awb: string, key: string, idempotencyKey: string, body: ReattemptBody, deadline: number) {
      const result = await request(scope, `/v1/shipments/${encodeURIComponent(awb)}/reattempt`, { key, body, idempotencyKey, timeoutMs: timeout(deadline) });
      const parsed = rescheduled.safeParse(result.body);
      if (!parsed.success || parsed.data.awb !== awb || parsed.data.next_attempt.date !== body.date || parsed.data.next_attempt.slot !== body.slot) {
        throw new TmsError(null); // Successful HTTP alone doesn't prove this booking.
      }
    },
  };
}
