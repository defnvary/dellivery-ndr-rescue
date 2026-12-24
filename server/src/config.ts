import { z } from 'zod';

const databaseNames = {
  development: 'dellivery_ndr_dev',
  test: 'dellivery_ndr_test',
  production: 'dellivery_ndr_prod',
} as const;

const atlasUri = z.string().regex(/^mongodb\+srv:\/\/\S+$/).refine(value => {
  const url = URL.parse(value);
  return url !== null && url.hostname.toLowerCase().endsWith('.mongodb.net') && !url.port && !url.hash;
});

const config = z.object({
  PORT: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(65_535)).prefault('3000'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: atlasUri,
  MONGODB_DB: z.string().optional(),
}).superRefine((settings, ctx) => {
  const expected = databaseNames[settings.NODE_ENV];
  if (settings.MONGODB_DB !== undefined && settings.MONGODB_DB !== expected) {
    ctx.addIssue({ code: 'custom', path: ['MONGODB_DB'], message: 'Database must match NODE_ENV' });
  }
  const path = URL.parse(settings.MONGODB_URI)?.pathname;
  if (path && path !== '/' && path !== `/${expected}`) {
    ctx.addIssue({ code: 'custom', path: ['MONGODB_URI'], message: 'URI database must match NODE_ENV' });
  }
}).transform(settings => ({ ...settings, MONGODB_DB: databaseNames[settings.NODE_ENV] }));

export function loadConfig(env: NodeJS.ProcessEnv) {
  const parsed = config.safeParse(env);
  if (!parsed.success) {
    const fields = new Set(parsed.error.issues.map(issue => issue.path[0]));
    throw new Error(`Invalid server config: ${[...fields].join(', ')}`);
  }
  return parsed.data;
}
