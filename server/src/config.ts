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
  ENABLE_EVAL_API: z.enum(['true', 'false']).default('false').transform(value => value === 'true'),
  TENANT_KEY_ENCRYPTION_KEY: z.string().optional(),
  FINGERPRINT_SECRET: z.string().optional(),
  EVAL_RETENTION_DAYS: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(30)).prefault('7'),
  TMS_DEMO_API_KEY: z.string().regex(/^[\x21-\x7e]{1,1024}$/).optional(),
  TMS_DEMO_AWBS: z.string().max(12_000).default('').transform(value => [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))])
    .pipe(z.array(z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)).max(100)),
  DEMO_ENROLLMENT_LIMIT: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(50)).prefault('10'),
  TMS_POLL_INTERVAL_SECONDS: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(15).max(600)).prefault('60'),
}).superRefine((settings, ctx) => {
  if (settings.ENABLE_EVAL_API) {
    for (const field of ['TENANT_KEY_ENCRYPTION_KEY', 'FINGERPRINT_SECRET'] as const) {
      const value = settings[field];
      const bytes = Buffer.from(value ?? '', 'base64');
      if (bytes.length !== 32 || bytes.toString('base64') !== value) {
        ctx.addIssue({ code: 'custom', path: [field], message: 'Expected 32 random bytes in base64' });
      }
    }
    if (settings.TENANT_KEY_ENCRYPTION_KEY && settings.TENANT_KEY_ENCRYPTION_KEY === settings.FINGERPRINT_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['FINGERPRINT_SECRET'], message: 'Must differ from encryption key' });
    }
  }
  if (settings.TMS_DEMO_AWBS.length && (!settings.ENABLE_EVAL_API || !settings.TMS_DEMO_API_KEY)) {
    ctx.addIssue({ code: 'custom', path: ['TMS_DEMO_AWBS'], message: 'Demo enrollment requires an enabled API and a dedicated key' });
  }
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
