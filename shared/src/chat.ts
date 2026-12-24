import { z } from 'zod';

export const replySchema = z.object({ messages: z.array(z.object({ text: z.string() })) });
export const chatSchema = z.object({
  messages: z.array(z.object({ role: z.enum(['agent', 'customer']), text: z.string() })),
  status: z.enum(['awaiting_slot', 'booked', 'pending', 'rejected']),
  timeline: z.array(z.object({ at: z.string(),
    kind: z.enum(['opened', 'reattempt_queued', 'reattempt_unknown', 'reattempt_rejected', 'reattempt_committed']),
    booking: z.object({ date: z.string(), slot: z.string() }).optional(),
  })),
});
export type ChatView = z.infer<typeof chatSchema>;
