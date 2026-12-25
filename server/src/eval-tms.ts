import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { backoff, retryable, TmsError } from './tms.ts';
import type { createTmsLane } from './tms.ts';
import { slots } from './reschedule.ts';
import type { Effect } from './policy.ts';

export const awbSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const keySchema = z.string().regex(/^[\x21-\x7e]{1,1024}$/);
const baseNdr = z.object({ ndr_id: z.string().min(1).max(128), awb: awbSchema, status: z.enum(['open', 'closed']).optional(),
  reason_code: z.string().max(80), brand: z.string().trim().max(100).optional(), attempted_at: z.string().max(64).refine(value => Number.isFinite(Date.parse(value))),
  customer: z.object({ phone: z.string().max(80).nullish(), preferred_language: z.string().max(35).nullish() }).nullish(),
  address: z.object({ city: z.string().trim().min(2).max(100).nullish() }).nullish(),
});
export type NdrRow = z.infer<typeof baseNdr>;
const ndr = baseNdr.required({ status: true });
const feed = <T extends z.ZodType>(row: T) => z.object({ data: z.array(row).max(50), next_page: z.number().int().positive().nullable() });
const awbFeed = feed(ndr);
const demoFeed = feed(baseNdr);
const rescheduled = z.object({ awb: awbSchema, status: z.literal('REATTEMPT_SCHEDULED'),
  next_attempt: z.object({ date: z.string(), slot: z.enum(slots) }) });
const writeResult = z.object({ awb: awbSchema, status: z.string(),
  address: z.object({ line1: z.string(), landmark: z.string().nullish(), city: z.string(), pincode: z.string() }).optional(),
  payment_mode: z.string().optional(), payment_link: z.string().nullable().optional(), opted_out: z.boolean().optional(),
});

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
        const parsed = awbFeed.safeParse(result.body);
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
    async listOpen(scope: string, key: string, page: number, deadline: number) {
      const result = await request(scope, `/v1/ndr?status=open&page=${page}&per_page=50`, { key, timeoutMs: timeout(deadline) });
      const parsed = demoFeed.safeParse(result.body);
      if (!parsed.success || (parsed.data.next_page !== null && parsed.data.next_page <= page)) throw new TmsError(null);
      return parsed.data;
    },
    async serviceable(scope: string, key: string, pincode: string, deadline: number) {
      const result = await request(scope, `/v1/pincodes/${encodeURIComponent(pincode)}`, { key, timeoutMs: timeout(deadline) });
      const parsed = z.object({ pincode: z.literal(pincode), valid: z.boolean(), serviceable: z.boolean() }).safeParse(result.body);
      if (!parsed.success) throw new TmsError(null);
      return parsed.data.valid && parsed.data.serviceable;
    },
    async write(scope: string, awb: string, key: string, idempotencyKey: string, effect: Effect, deadline: number, beforeSend?: () => Promise<boolean>) {
      const { body, action } = effect;
      const result = await request(scope, `/v1/shipments/${encodeURIComponent(awb)}/${action}`, { key, body, idempotencyKey, timeoutMs: timeout(deadline), beforeSend });
      if (effect.action === 'reattempt') {
        const parsed = rescheduled.safeParse(result.body);
        if (parsed.success && parsed.data.awb === awb && parsed.data.next_attempt.date === effect.body.date && parsed.data.next_attempt.slot === effect.body.slot) return;
        throw new TmsError(null);
      }
      const view = writeResult.safeParse(result.body);
      if (!view.success || view.data.awb !== awb) throw new TmsError(null);
      const data = view.data;
      if (effect.action === 'address' && data.address && Object.entries(effect.body).every(([field, value]) => data.address?.[field as keyof typeof data.address] === value)) return;
      if (effect.action === 'payment-mode' && data.payment_mode === 'PREPAID_PENDING' && data.payment_link) return;
      if (effect.action === 'rto' && data.status === 'RTO_CONFIRMED') return;
      if (effect.action === 'opt-out' && data.opted_out === true) return;
      throw new TmsError(null); // A response must prove this particular mutation; never relay raw TMS data.
    },
  };
}
