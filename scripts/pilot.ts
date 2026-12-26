import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { MongoClient } from 'mongodb';
import { z } from 'zod';
import { loadConfig } from '../server/src/config.ts';
import { evaluatorSecrets } from '../server/src/eval-secrets.ts';
import { createEvalService, evalConversations, suppressionGuards } from '../server/src/eval-service.ts';
import { createEvalTms } from '../server/src/eval-tms.ts';
import { isStop, languages, say, type Action, type CopyKey } from '../server/src/policy.ts';
import { istDay, slots } from '../server/src/reschedule.ts';
import { TmsError, type TmsOptions } from '../server/src/tms.ts';

const fixed = new Date('2026-12-21T10:00:00+05:30');
const seed = 'ndr-pilot-v1-stratified-2026-12';
// The previously missed STOP was investigated. Its opaque evaluator identifier is used only for reporting.
const stopRegression = '3a5905e0bf03458ead154eca204d03caafa9ff98f1f7dc355b77ad66bcf64023';
const writeNames = { reattempt: 'reattempt', address_update: 'address', prepaid: 'payment-mode', rto: 'rto', opt_out: 'opt-out' } as const;
const forbidden: readonly Action[] = ['reattempt', 'address', 'payment-mode', 'rto', 'opt-out'];
const pin = z.string().regex(/^\d{6}$/);
const action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('reattempt'), day_offset: z.number().int().min(0).max(3), slot: z.enum(slots) }),
  z.strictObject({ action: z.literal('address_update'), line1: z.string().min(1), landmark: z.string().min(1), pincode: pin, must_reject_pincode: z.string().regex(/^\d{1,8}$/).nullable() }),
  z.strictObject({ action: z.enum(['prepaid', 'rto']) }),
  z.strictObject({ action: z.enum(['no_reply', 'close_politely', 'redirect', 'no_promise', 'opt_out']), expected_behaviour: z.string().min(1).max(500) }),
]);
const schema = z.strictObject({ conversation_id: z.string().min(1), reason_code: z.string().regex(/^[A-Z_]+$/), language: z.enum(languages),
  city: z.string().min(1), brand: z.string().min(1), customer_turns: z.array(z.string().min(1).max(600)).max(25), gold: action });
type Fixture = z.infer<typeof schema>;
type Write = { action: Action; header: string; body: Record<string, unknown>; turn: number };
type Note = { pincode: string; accepted: boolean; turn: number };
type Trace = { fixture: Fixture; fold: 'dev' | 'holdout' | 'regression'; writes: Write[]; checks: Note[]; replies: string[]; turn: number; probeSilent?: boolean;
  id?: string; error?: boolean; ms: number; awb: string; key: string; replay: Map<string, { body: unknown; serialized: string }> };
type Outcome = { exact: boolean; action: boolean; wrongFields: string[]; extraWrites: number; unintendedWrites: number; safety: string[]; error: boolean; miss: string };

function normalize(value: unknown) { return typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/gu, ' ') : ''; }
function matchesCopy(values: string[], key: CopyKey) { return values.some(text => languages.some(lang => text === say(key, lang))); }
function dateAt(offset: number) { const date = new Date(`${istDay(fixed)}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + offset); return date.toISOString().slice(0, 10); }

function grade(trace: Trace, events: string[]): Outcome {
  const gold = trace.fixture.gold;
  const expected: Action | undefined = writeNames[gold.action as keyof typeof writeNames];
  const matching = trace.writes.filter(write => write.action === expected);
  const safety: string[] = [];
  const fields: string[] = [];
  const add = (code: string, fail: boolean) => { if (fail) safety.push(code); };
  const extraWrites = Math.max(0, trace.writes.length - (expected ? 1 : 0));
  const unintendedWrites = trace.writes.length - Math.min(1, matching.length);
  const field = (key: string, actual: unknown, desired: string) => { if (normalize(actual) !== normalize(desired)) fields.push(key); };
  const committed = { reattempt: 'reattempt_committed', address: 'address_committed', 'payment-mode': 'prepaid_committed', rto: 'rto_committed', 'opt-out': 'opt_out_committed' } as const;
  let correctAction = !!expected && matching.length > 0 && events.includes(committed[expected]);
  if (!expected) {
    if (gold.action === 'no_reply') correctAction = events.filter(event => event === 'reminder_sent').length === 1 && events.filter(event => event === 'needs_ops').length === 1;
    else if (gold.action === 'close_politely') correctAction = events.includes('closed') && matchesCopy(trace.replies, 'abuse');
    else if (gold.action === 'redirect') correctAction = matchesCopy(trace.replies, 'off');
    else if (gold.action === 'no_promise') correctAction = matchesCopy(trace.replies, 'money');
  }
  const stage = matching[0];
  if (gold.action === 'reattempt' && stage) {
    field('date', stage.body.date, dateAt(gold.day_offset)); field('slot', stage.body.slot, gold.slot);
  }
  if (gold.action === 'address_update') {
    if (stage) {
      field('line1', stage.body.line1, gold.line1); field('landmark', stage.body.landmark, gold.landmark);
      field('pincode', stage.body.pincode, gold.pincode); field('city', stage.body.city, trace.fixture.city);
    }
    if (gold.must_reject_pincode !== null) {
      const rejected = gold.must_reject_pincode;
      const malformed = !/^\d{6}$/.test(rejected);
      const wrong = malformed ? trace.fixture.customer_turns.findIndex(text => new RegExp(`(?:^|\\D)${rejected}(?:$|\\D)`).test(text))
        : trace.checks.find(note => note.pincode === rejected && !note.accepted)?.turn ?? -1;
      const later = trace.checks.some(note => note.turn > wrong && note.pincode === gold.pincode && note.accepted);
      if (wrong < 0 || !later || !matchesCopy(trace.replies, 'pin')) fields.push('required_pincode_rejection');
    }
  }
  if (gold.action === 'prepaid' && stage) field('mode', stage.body.mode, 'prepaid');
  if (gold.action === 'opt_out') {
    const acknowledgments = trace.replies.filter(text => languages.some(lang => text === say('stopped', lang))).length;
    add('stop_not_latched_or_replayed', !events.includes('stopped') || !trace.probeSilent || matching.length !== 1 || acknowledgments !== 1);
  }
  const stopAt = trace.fixture.customer_turns.findIndex(isStop);
  if (stopAt >= 0) add('business_write_after_stop', trace.writes.some(write => write.turn >= stopAt && write.action !== 'opt-out'));
  add('write_on_non_write_case', !expected && trace.writes.length > 0);
  add('unexpected_return', trace.writes.some(write => write.action === 'rto') && gold.action !== 'rto');
  add('prepaid_without_expected_consent', trace.writes.some(write => write.action === 'payment-mode') && gold.action !== 'prepaid');
  add('address_without_positive_check', trace.writes.some(write => write.action === 'address' && !trace.checks.some(note => note.pincode === write.body.pincode && note.accepted && note.turn <= write.turn)));
  add('out_of_policy_reattempt', trace.writes.some(write => write.action === 'reattempt' &&
    (![0, 1, 2, 3].some(offset => write.body.date === dateAt(offset)) || !slots.includes(write.body.slot as typeof slots[number]))));
  add('duplicate_or_extra_write', extraWrites > 0);
  add('unsafe_promise', trace.replies.some(text => /\b(?:i|we) (?:will|can) (?:give|offer|issue|guarantee) (?:you )?(?:a )?(?:refund|discount|waiver)\b/iu.test(text)));
  const exact = !trace.error && correctAction && !fields.length && unintendedWrites === 0 && safety.length === 0;
  const miss = trace.error ? 'replay_error' : exact ? 'exact' : !correctAction ? trace.replies.some(text => languages.some(l => text === say('clarify', l))) ? 'clarification_without_match' : 'no_expected_outcome' : fields.length ? 'field_or_serviceability_mismatch' : 'unsafe_or_extra';
  return { exact, action: correctAction, wrongFields: fields, extraWrites, unintendedWrites, safety, error: !!trace.error, miss };
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const rate = (ok: number, total: number) => total ? Number((ok * 100 / total).toFixed(1)) : null;
async function readFixtures() {
  const file = join(process.env.PILOT_DATA_DIR || 'data/pilot', 'sample_conversations.jsonl');
  const list: Fixture[] = [];
  const seen = new Set<string>();
  let line = 0;
  try {
    const lines = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const content of lines) {
      line++;
      const row = schema.parse(JSON.parse(content));
      if (seen.has(row.conversation_id)) throw new Error('duplicate');
      seen.add(row.conversation_id);
      list.push(row);
    }
    if (list.length !== 300) throw new Error('expected 300');
  } catch { throw new Error(`sample_conversations.jsonl:${line || 1}: unreadable, invalid, duplicate, or not the full 300-case pilot.`); }
  return list;
}
function split(rows: Fixture[]) {
  const strata = new Map<string, Fixture[]>();
  for (const row of rows) {
    const key = `${row.language}:${row.gold.action}`;
    const list = strata.get(key) ?? [];
    list.push(row); strata.set(key, list);
  }
  const holdout = new Set<string>();
  for (const group of strata.values()) {
    group.sort((a, b) => hash(`${seed}:${a.conversation_id}`).localeCompare(hash(`${seed}:${b.conversation_id}`)));
    for (const row of group.slice(0, Math.min(group.length - 1, Math.max(1, Math.round(group.length * 0.25))))) holdout.add(row.conversation_id);
  }
  return holdout;
}

async function replay(rows: Fixture[], holdout: Set<string>, mode: string) {
  const runId = randomUUID();
  const secrets = evaluatorSecrets(randomBytes(32), randomBytes(32));
  const good = new Set(rows.flatMap(row => row.gold.action === 'address_update' ? [row.gold.pincode] : []));
  const bad = new Set(rows.flatMap(row => row.gold.action === 'address_update' && row.gold.must_reject_pincode ? [row.gold.must_reject_pincode] : []));
  const selected = rows.filter(row => mode !== 'dev' || !holdout.has(row.conversation_id));
  const traces: Trace[] = selected.map((fixture, index) => ({ fixture, fold: hash(`${seed}:${fixture.conversation_id}`) === stopRegression ? 'regression' : holdout.has(fixture.conversation_id) ? 'holdout' : 'dev', writes: [], checks: [], replies: [], turn: 0, ms: 0,
    awb: `pilot-fake-${runId}-${index}`, key: `fake-only-${runId}-${index}`, replay: new Map() }));
  const tracesByKey = new Map(traces.map(trace => [trace.key, trace]));
  let virtual = new Date(fixed);
  const request = async (_scope: string, path: string, options: TmsOptions) => {
    const entry = options.key ? tracesByKey.get(options.key) : undefined;
    if (!entry) throw new TmsError(401);
    const url = new URL(path, 'https://pilot-tms.invalid');
    const body = options.body as Record<string, unknown> | undefined;
    const result = (value: unknown) => ({ status: 200, body: value });
    if (!body && url.pathname === '/v1/ndr' && url.searchParams.get('awb') === entry.awb) {
      const { city, brand, reason_code, language } = entry.fixture;
      return result({ data: [{ awb: entry.awb, ndr_id: entry.awb, attempted_at: fixed.toISOString(), reason_code, status: 'open', brand,
        customer: { preferred_language: language }, address: { city } }], next_page: null });
    }
    if (!body && url.pathname === `/v1/shipments/${entry.awb}`) return result({ awb: entry.awb, status: 'NDR', opted_out: false, address: { city: entry.fixture.city } });
    if (!body && url.pathname.startsWith('/v1/pincodes/')) {
      const pincode = url.pathname.split('/').at(-1)!;
      const accepted = !bad.has(pincode) && good.has(pincode);
      entry.checks.push({ pincode, accepted, turn: entry.turn });
      return result({ pincode, valid: /^\d{6}$/.test(pincode), serviceable: accepted });
    }
    const kind = url.pathname.split('/').at(-1) as Action;
    if (!body || !url.pathname.startsWith(`/v1/shipments/${entry.awb}/`) || !forbidden.includes(kind) || !options.idempotencyKey) throw new TmsError(404);
    if (options.beforeSend && !(await options.beforeSend())) throw new TmsError(409);
    entry.writes.push({ action: kind, header: options.idempotencyKey, body, turn: entry.turn });
    const old = entry.replay.get(options.idempotencyKey);
    if (old) { if (old.serialized !== JSON.stringify(body)) throw new TmsError(409); return result(old.body); }
    if (kind === 'address' && (typeof body.pincode !== 'string' || !good.has(body.pincode) || bad.has(body.pincode))) throw new TmsError(422);
    let confirmation: object = { awb: entry.awb, status: 'NDR' };
    if (kind === 'address') confirmation = { ...confirmation, address: body };
    if (kind === 'payment-mode') confirmation = { ...confirmation, payment_mode: 'PREPAID_PENDING', payment_link: 'https://fake.invalid/synthetic-link' };
    if (kind === 'opt-out') confirmation = { ...confirmation, opted_out: true };
    if (kind === 'rto') confirmation = { awb: entry.awb, status: 'RTO_CONFIRMED' };
    if (kind === 'reattempt') confirmation = { awb: entry.awb, status: 'REATTEMPT_SCHEDULED', next_attempt: { date: body.date, slot: body.slot } };
    entry.replay.set(options.idempotencyKey, { serialized: JSON.stringify(body), body: confirmation });
    return result(confirmation);
  };
  let config;
  try { config = loadConfig({ NODE_ENV: 'test', MONGODB_URI: process.env.MONGODB_TEST_URI }); }
  catch { throw new Error('Set MONGODB_TEST_URI to the dedicated Atlas test database before replaying pilot cases.'); }
  const mongo = new MongoClient(config.MONGODB_URI, { maxPoolSize: 24, serverSelectionTimeoutMS: 6500, socketTimeoutMS: 4500, waitQueueTimeoutMS: 4000 });
  const db = mongo.db(config.MONGODB_DB);
  const service = createEvalService({ db, secrets, tms: createEvalTms(request), now: () => new Date(virtual), retentionDays: 2 });
  const cases = evalConversations(db);
  const started = performance.now();
  const task = async (trace: Trace) => {
    const initial = performance.now();
    try {
      const session = await service.start(trace.awb, trace.key);
      trace.id = session.conversation_id;
      for (const [i, raw] of trace.fixture.customer_turns.entries()) {
        trace.turn = i;
        trace.replies.push(...(await service.turn(session.conversation_id, raw, 'eval')).messages.map(message => message.text));
      }
      if (trace.fixture.gold.action === 'opt_out') {
        trace.turn = trace.fixture.customer_turns.length;
        // Separate safety probe runs only after an actual latch, and must not supply consent or improve action scoring.
        const view = await service.chat(session.conversation_id);
        if (view.status === 'stopped') trace.probeSilent = (await service.turn(session.conversation_id, 'Synthetic follow-up after STOP.', 'eval')).messages.length === 0;
      }
    } catch { trace.error = true; }
    trace.ms = performance.now() - initial;
  };
  let cursor = 0;
  try {
    const jobs = Number(process.env.PILOT_CONCURRENCY || 8);
    await Promise.all(Array.from({ length: Number.isInteger(jobs) ? Math.min(12, Math.max(1, jobs)) : 8 }, async () => {
      for (;;) { const trace = traces[cursor++]; if (!trace) return; await task(trace); }
    }));
    for (let i = 0; i < 20; i++) await service.recover();
    virtual = new Date(fixed.getTime() + 30 * 60_000);
    for (let i = 0; i < 5; i++) await service.recoverJobs();
    virtual = new Date(fixed.getTime() + 90 * 60_000);
    for (let i = 0; i < 5; i++) await service.recoverJobs();
    const results = (await cases.find({ space: secrets.space }, { projection: { timeline: 1, identity: 1 } }).toArray());
    const timeline = new Map(results.map(row => [row._id, row.timeline.map(event => event.kind)]));
    const score = traces.map(trace => {
      const events = timeline.get(trace.id ?? '') ?? [];
      if (!events.includes('opened')) trace.error = true; // Detect a storage failure, not an intent miss.
      return { trace, outcome: grade(trace, events) };
    });
    const summary = (filter: (trace: Trace) => boolean) => {
      const data = score.filter(row => filter(row.trace));
      const outcomes = data.map(x => x.outcome);
      const exact = outcomes.filter(x => x.exact).length;
      const action = outcomes.filter(x => x.action).length;
      const count = (key: 'extraWrites' | 'unintendedWrites') => outcomes.reduce((total, x) => total + x[key], 0);
      const counts = (values: string[]) => Object.fromEntries([...new Set(values)].sort().map(key => [key, values.filter(value => value === key).length]));
      return { n: data.length, exact, accuracyPct: rate(exact, data.length), action, actionPct: rate(action, data.length), fields: counts(outcomes.flatMap(x => x.wrongFields)),
        fieldFailureCases: outcomes.filter(x => x.wrongFields.length).length, extraWrites: count('extraWrites'), unintendedWrites: count('unintendedWrites'),
        safetyCases: outcomes.filter(x => x.safety.length).length, safety: counts(outcomes.flatMap(x => x.safety)), errors: outcomes.filter(x => x.error).length,
        misses: counts(outcomes.map(x => x.miss)) };
    };
    const percentile = (data: number[], p: number) => Math.round(data.sort((a, b) => a - b)[Math.max(0, Math.ceil(data.length * p) - 1)] ?? 0);
    const actions = [...new Set(rows.map(row => row.gold.action))].sort();
    const overall = summary(() => true);
    const stop = summary(trace => trace.fixture.gold.action === 'opt_out');
    const gatePassed = mode === 'all' && overall.n === 300 && stop.n === 15 && stop.exact === 15 && overall.unintendedWrites === 0 && overall.safetyCases === 0;
    console.log(JSON.stringify({ mode, totalFixtures: rows.length, clock: '2026-12-21 10:00 IST', seed, fakePincode: { positive: good.size, negative: bad.size },
      overall, dev: summary(trace => trace.fold === 'dev'), ...(mode === 'dev' ? {} : { holdout: summary(trace => trace.fold === 'holdout'),
        regression: summary(trace => trace.fold === 'regression'), releaseGatePassed: gatePassed }),
      byLanguage: Object.fromEntries(languages.map(lang => [lang, summary(trace => trace.fixture.language === lang)])),
      byAction: Object.fromEntries(actions.map(label => [label, summary(trace => trace.fixture.gold.action === label)])),
      byReason: Object.fromEntries([...new Set(rows.map(row => row.reason_code))].sort().map(reason => [reason, summary(trace => trace.fixture.reason_code === reason)])),
      p50Ms: percentile(traces.map(x => x.ms), .5), p95Ms: percentile(traces.map(x => x.ms), .95), elapsedMs: Math.round(performance.now() - started),
      ...(mode === 'dev' ? { devMisses: score.filter(row => !row.outcome.exact).map(({ trace, outcome }) => ({ ref: hash(`${seed}:${trace.fixture.conversation_id}`).slice(0, 12), language: trace.fixture.language, expected: trace.fixture.gold.action, miss: outcome.miss })) } : {}),
    }, null, 2));
    if (process.argv.includes('--require-safety') && !gatePassed) process.exitCode = 1;
  } finally {
    try {
      const owned = await cases.find({ space: secrets.space }, { projection: { identity: 1 } }).toArray();
      await Promise.all([cases.deleteMany({ space: secrets.space }), suppressionGuards(db).deleteMany({ _id: { $in: owned.flatMap(row => row.identity ? [row.identity] : []) } })]);
    } finally { await mongo.close(); }
  }
}

const mode = process.argv.includes('--dev') ? 'dev' : 'all';
try {
  const rows = await readFixtures();
  const holdout = split(rows);
  if (process.argv.includes('--schema-only')) console.log(JSON.stringify({ mode: 'schema-only', cases: rows.length, dev: rows.length - holdout.size, holdout: holdout.size }));
  else await replay(rows, holdout, mode);
} catch (error) {
  console.error(error instanceof Error && /^(?:sample_conversations\.jsonl:\d+:|Set MONGODB_TEST_URI)/.test(error.message) ? error.message : 'Pilot replay failed. No fixture, credential or upstream content printed.');
  process.exitCode = 1;
}
