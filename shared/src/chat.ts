import { z } from 'zod';

export const replySchema = z.object({ messages: z.array(z.object({ text: z.string() })) });
export const chatSchema = z.object({
  messages: z.array(z.object({ role: z.enum(['agent', 'customer', 'human']), text: z.string() })),
  status: z.enum(['awaiting_slot', 'booked', 'pending', 'rejected', 'resolved', 'stopped', 'closed', 'needs_ops']),
  timeline: z.array(z.object({ at: z.string(),
    kind: z.enum(['opened', 'reattempt_queued', 'reattempt_unknown', 'reattempt_rejected', 'reattempt_committed',
      'address_queued', 'address_unknown', 'address_rejected', 'address_committed', 'prepaid_queued', 'prepaid_unknown', 'prepaid_rejected', 'prepaid_committed',
      'rto_queued', 'rto_unknown', 'rto_rejected', 'rto_committed', 'opt_out_queued', 'opt_out_unknown', 'opt_out_rejected', 'opt_out_committed',
      'reminder_sent', 'needs_ops', 'closed', 'stopped', 'human_reply', 'takeover', 'release', 'human_resolved', 'ops_note']),
    booking: z.object({ date: z.string(), slot: z.string() }).optional(),
  })),
});
export type ChatView = z.infer<typeof chatSchema>;
