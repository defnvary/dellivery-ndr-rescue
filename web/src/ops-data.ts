import { z } from 'zod';
import { chatSchema } from '@dellivery/shared/chat';

const summary = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{43}$/), owner: z.enum(['human', 'bot']), status: z.enum(['opted_out', 'resolved', 'closed', 'needs_ops', 'active']),
  brand: z.string(), reason: z.string(), lang: z.enum(['en', 'hinglish', 'hi', 'ta']), version: z.number(), firstContactAt: z.string().nullable(),
  resolvedAt: z.string().nullable(), outcome: z.string().nullable(), rescued: z.boolean(), ageMinutes: z.number().nullable() });
const command = z.object({ action: z.string(), state: z.enum(['queued', 'in_flight', 'unknown', 'committed', 'rejected', 'canceled']),
  attempts: z.number(), stagedAt: z.string(), dueAt: z.string().nullable(), booking: z.object({ date: z.string(), slot: z.string() }).optional() }).nullable();
export const casesSchema = z.object({ rows: z.array(summary), total: z.number(), page: z.number(), pageSize: z.number(), brands: z.array(z.string()), reasons: z.array(z.string()),
  metrics: z.object({ contacted: z.number(), resolved: z.number(), rescued: z.number(), rescuedPercent: z.number().nullable(), medianResolveMs: z.number().nullable(),
    rto: z.number(), human: z.number(), unresolved: z.number() }) });
export const detailSchema = summary.extend({ messages: chatSchema.shape.messages, timeline: chatSchema.shape.timeline, command, optOut: command,
  notes: z.array(z.object({ at: z.string(), text: z.string() })) });
export type Cases = z.infer<typeof casesSchema>;
export type Detail = z.infer<typeof detailSchema>;
