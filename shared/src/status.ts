import { z } from 'zod';

export const readinessSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ready') }),
  z.object({ status: z.literal('not_ready') }),
]);
export type Readiness = z.infer<typeof readinessSchema>;
