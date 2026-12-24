import { z } from 'zod';

const config = z.object({
  PORT: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(65_535)).prefault('3000'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\/\S+$/),
  MONGODB_DB: z.string().regex(/^[a-zA-Z0-9_-]{1,63}$/).default('dellivery_ndr'),
});

export function loadConfig(env: NodeJS.ProcessEnv) {
  const parsed = config.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid server config: ${parsed.error.issues.map(issue => issue.path[0]).join(', ')}`);
  }
  return parsed.data;
}
