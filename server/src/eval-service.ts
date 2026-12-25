import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { ClientSession, Db, Filter, UpdateFilter } from 'mongodb';
import type { evaluatorSecrets, SealedKey } from './eval-secrets.ts';
import type { createEvalTms, NdrRow } from './eval-tms.ts';
import { accepted, classifyLanguage, decide, isStop, languageOf, openingFor, say, slotLabel, type Action, type Effect, type Language, type Proposal, type Decision } from './policy.ts';
import type { Booking } from './reschedule.ts';
import { backoff, retryable, TmsDispatchCanceled, TmsError } from './tms.ts';

type Message = { role: 'agent' | 'customer' | 'human'; text: string };
type ActionEvent = `${'reattempt' | 'address' | 'prepaid' | 'rto' | 'opt_out'}_${'queued' | 'unknown' | 'rejected' | 'committed'}`;
type TimelineEvent = { at: Date; kind: ActionEvent | 'opened' | 'reminder_sent' | 'needs_ops' | 'closed' | 'stopped' | 'human_reply' |
  'takeover' | 'release' | 'human_resolved' | 'ops_note'; booking?: Booking };
export type OpsAction = 'takeover' | 'release' | 'messages' | 'resolve' | 'notes';
type Command = Effect & { idempotencyKey: string; state: 'queued' | 'in_flight' | 'unknown' | 'committed' | 'rejected' | 'canceled';
  attempts: number; stagedAt: Date; dueAt?: Date; claim?: string };
type Conversation = { _id: string; space: string; scope: string; caseHash: string; awb?: string; credential?: SealedKey; expiresAt: Date;
  messages: Message[]; timeline: TimelineEvent[]; command?: Command; stopCommand?: Command;
  kind?: 'eval' | 'demo'; identity?: string; reason?: string; lang?: Language; initialLang?: Language; version?: number; proposal?: Proposal;
  redirected?: boolean; lifecycle?: 'active' | 'needs_ops' | 'closed' | 'stopped'; job?: { kind: 'reminder' | 'handoff'; dueAt: Date };
  owner?: 'bot' | 'human'; brand?: string; knownCity?: string; firstContactAt?: Date; resolvedAt?: Date; notes?: { at: Date; text: string }[];
};
type Guard = { _id: string; fence: number; stopped?: boolean };

export class EvalError extends Error {
  readonly status: number;
  constructor(status: number, code: string) { super(code); this.status = status; }
}

export function evalConversations(db: Db) { return db.collection<Conversation>('eval_conversations', { writeConcern: { w: 'majority' } }); }
export function suppressionGuards(db: Db) { return db.collection<Guard>('customer_guards', { writeConcern: { w: 'majority' } }); }
const token = () => randomBytes(32).toString('base64url');
const leaseMs = 10_000;
const recoveryMs = 30 * 60_000;
const maxAttempts = 5;
const silence = { messages: [] as { text: string }[] };
const agent = (text: string): Message => ({ role: 'agent', text });
const reply = (text: string) => ({ messages: [{ text }] });
const actionNames = { reattempt: 'reattempt', address: 'address', 'payment-mode': 'prepaid', rto: 'rto', 'opt-out': 'opt_out' } as const;
const kind = (action: Action, state: 'queued' | 'unknown' | 'rejected' | 'committed'): ActionEvent => `${actionNames[action]}_${state}`;
function effectOf(command: Command): Effect {
  const legacy = command as { action?: Action; body: Effect['body'] };
  return legacy.action ? command : { action: 'reattempt', body: legacy.body as Extract<Effect, { action: 'reattempt' }>['body'] };
}
const bookingOf = (effect: Effect) => effect.action === 'reattempt' ? { booking: { date: effect.body.date, slot: effect.body.slot } } : {};
const staged = (effect: Effect, at: Date): Command => ({ ...effect, idempotencyKey: token(), state: 'queued', attempts: 0, stagedAt: at, dueAt: at });
const active = { lifecycle: { $nin: ['closed', 'needs_ops', 'stopped'] as ('closed' | 'needs_ops' | 'stopped')[] } };
const bot = { ...active, owner: { $ne: 'human' as const } };

export function createEvalService({ db, tms, secrets, retentionDays = 7, now = () => new Date(), demoKey,
  reminderMs = 30 * 60_000, handoffMs = 60 * 60_000 }: {
  db: Db; tms: ReturnType<typeof createEvalTms>; secrets: ReturnType<typeof evaluatorSecrets>; retentionDays?: number; now?: () => Date;
  demoKey?: string; reminderMs?: number; handoffMs?: number;
}) {
  const conversations = evalConversations(db);
  const guards = suppressionGuards(db);
  const demoScope = demoKey ? secrets.scope(demoKey) : undefined;
  const identityFor = (scope: string, awb: string, phone?: string | null) => {
    const digits = phone?.replace(/[^0-9]/g, '') ?? '';
    const local = (phone && /^\+?[0-9() .-]+$/.test(phone)) && (digits.length === 10 || (digits.length === 12 && digits.startsWith('91')) || (digits.length === 13 && digits.startsWith('091'))) ? digits.slice(-10) : '';
    return secrets.scope(`${scope}:${local ? `phone:${local}` : `awb:${awb}`}`);
  };
  const identityOf = (row: Conversation) => row.identity ?? identityFor(row.scope, row.awb ?? row.caseHash);
  const isSuppressed = async (row: Conversation) => row.lifecycle === 'stopped' || !!(await guards.findOne({ _id: identityOf(row), stopped: true }));
  function readQuery(id: string): Filter<Conversation> { return { _id: id, space: secrets.space, expiresAt: { $gt: new Date() } }; }
  async function find(id: string, audience?: 'eval' | 'chat') {
    const row = await conversations.findOne({ ...readQuery(id), ...(audience === 'eval' ? { kind: { $ne: 'demo' } } : {}) });
    if (!row) throw new EvalError(404, 'conversation_not_found');
    return row;
  }

  // A shared customer guard is touched in the same transaction as every message or command stage.
  // This orders reminder/human writes and STOP across shipments, not just within one case.
  async function guarded<T>(identity: string, work: (session: ClientSession, suppressed: boolean) => Promise<T>): Promise<T> {
    const run = () => db.client.withSession(session => session.withTransaction(async () => {
      const guard = await guards.findOneAndUpdate({ _id: identity }, { $inc: { fence: 1 } }, { upsert: true, returnDocument: 'after', session });
      if (!guard) throw new EvalError(503, 'conversation_unavailable');
      return work(session, guard.stopped === true);
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, maxCommitTimeMS: 1800, timeoutMS: 2800 }));
    try { return await run(); } catch (error) { if ((error as { code?: number })?.code === 11000) return run(); throw error; }
  }

  async function enroll(ndr: NdrRow, key: string, channel: 'eval' | 'demo', deadline: number) {
    const scope = secrets.scope(key);
    const caseHash = createHash('sha256').update(`${scope}:${ndr.ndr_id}`).digest('hex');
    const query = { scope, caseHash };
    const previous = await conversations.findOne(query);
    if (previous) {
      if (previous.space !== secrets.space) throw new EvalError(503, 'conversation_unavailable');
      if (previous.expiresAt <= new Date()) throw new EvalError(410, 'conversation_expired');
      return { conversation_id: previous._id, ...(await isSuppressed(previous) || previous.lifecycle === 'closed' || previous.lifecycle === 'needs_ops' || previous.owner === 'human' || previous.resolvedAt ? silence
        : reply(openingFor(previous.reason ?? ndr.reason_code, previous.initialLang ?? 'en'))) };
    }
    if (ndr.status === 'closed' || !(await tms.eligibleShipment(scope, ndr.awb, key, deadline))) throw new EvalError(404, 'ndr_not_found');
    const identity = identityFor(scope, ndr.awb, ndr.customer?.phone);
    const id = token();
    const at = now();
    const lang = languageOf(ndr.customer?.preferred_language);
    const text = openingFor(ndr.reason_code, lang);
    const fresh: Conversation = { _id: id, space: secrets.space, ...query, kind: channel, identity, awb: ndr.awb, reason: ndr.reason_code, lang, initialLang: lang, version: 0,
      credential: secrets.seal(key, scope, id), lifecycle: 'active', owner: 'bot', brand: ndr.brand || 'Unspecified',
      ...(ndr.address?.city ? { knownCity: ndr.address.city } : {}), firstContactAt: at, job: { kind: 'reminder', dueAt: new Date(at.getTime() + reminderMs) },
      // Credential retention is wall-clock security state, not part of the simulated IST business clock.
      expiresAt: new Date(Date.now() + retentionDays * 86_400_000), messages: [agent(text)], timeline: [{ at, kind: 'opened' }] };
    return guarded(identity, async (session, suppressed) => {
      if (suppressed) throw new EvalError(404, 'ndr_not_found');
      const row = await conversations.findOneAndUpdate(query, { $setOnInsert: fresh }, { upsert: true, returnDocument: 'after', session });
      if (!row || row.space !== secrets.space) throw new EvalError(503, 'conversation_unavailable');
      return { conversation_id: row._id, ...reply(openingFor(row.reason ?? ndr.reason_code, row.lang ?? 'en')) };
    });
  }

  async function dispatch(id: string, deadline: number, field: 'command' | 'stopCommand' = 'command') {
    const instant = new Date();
    if (deadline - instant.getTime() < 450) return;
    const lease = token();
    const row = await conversations.findOneAndUpdate({ ...readQuery(id),
      ...(field === 'command' ? bot : {}),
      [`${field}.state`]: { $in: ['queued', 'unknown', 'in_flight'] }, [`${field}.dueAt`]: { $lte: instant },
      [`${field}.attempts`]: { $lt: maxAttempts }, [`${field}.stagedAt`]: { $gt: new Date(instant.getTime() - recoveryMs) },
    }, { $set: { [`${field}.state`]: 'in_flight', [`${field}.claim`]: lease, [`${field}.dueAt`]: new Date(instant.getTime() + leaseMs) },
      $inc: { [`${field}.attempts`]: 1, version: 1 } }, { returnDocument: 'after' });
    const command = row?.[field];
    if (!row || !command || !row.awb || !row.credential) return;
    const effect = effectOf(command);
    const claim = { _id: id, [`${field}.claim`]: lease, [`${field}.state`]: 'in_flight' } as Filter<Conversation>;
    let failure: unknown;
    let succeeded = false;
    const check = async () => {
      if (field === 'stopCommand') return true;
      const latest = await conversations.findOne({ ...claim, ...bot }, { projection: { identity: 1, scope: 1, awb: 1, caseHash: 1, lifecycle: 1 } });
      return !!latest && !(await isSuppressed(latest));
    };
    try {
      if (!(await check())) throw new TmsDispatchCanceled();
      const key = secrets.open(row.credential, row.scope, id);
      // A delayed first address dispatch rechecks serviceability. A replay of an ambiguous write must keep the original command.
      if (effect.action === 'address' && command.attempts === 1 && Date.now() - command.stagedAt.getTime() >= 120_000 &&
          !(await tms.serviceable(row.scope, key, effect.body.pincode, deadline))) throw new TmsError(422);
      await tms.write(row.scope, row.awb, key, command.idempotencyKey, effect, deadline, check);
      succeeded = true;
    } catch (error) { failure = error; }
    const finalize = async (session: ClientSession | undefined, suppressed: boolean) => {
      const current = await conversations.findOne(claim, { session });
      if (!current) return;
      const terminal = failure instanceof TmsError && !retryable(failure) && command.attempts === 1 && failure.status !== 409;
      const canceled = failure instanceof TmsDispatchCanceled && command.attempts === 1;
      const next = Math.max(Date.now() + backoff(command.attempts), failure instanceof TmsError ? failure.retryAt ?? 0 : 0);
      const automatic = !succeeded && retryable(failure) && (field === 'stopCommand' || (!suppressed && (current.lifecycle === 'active' || current.lifecycle === undefined))) && command.attempts < maxAttempts && next < command.stagedAt.getTime() + recoveryMs;
      const state = succeeded ? 'committed' : canceled ? 'canceled' : terminal ? 'rejected' : 'unknown';
      const event = state === 'canceled' ? null : { at: now(), kind: kind(effect.action, state), ...(succeeded ? bookingOf(effect) : {}) };
      const message = field === 'command' && !suppressed && current.owner !== 'human' && (current.lifecycle === 'active' || current.lifecycle === undefined) && (succeeded || terminal)
        ? agent(succeeded ? accepted(effect, current.lang ?? 'en') : say('rejected', current.lang ?? 'en')) : null;
      const update: UpdateFilter<Conversation> = {
        $set: { [`${field}.state`]: state, ...(automatic ? { [`${field}.dueAt`]: new Date(next) } : {}),
          ...(succeeded && field === 'command' && !current.resolvedAt ? { resolvedAt: now() } : {}) },
        $inc: { version: 1 }, $unset: { [`${field}.claim`]: '', ...(!automatic ? { [`${field}.dueAt`]: '' } : {}) },
        ...(event || message ? { $push: { ...(event ? { timeline: event } : {}), ...(message ? { messages: { $each: [message], $slice: -40 } } : {}) } } : {}),
      };
      await conversations.updateOne(claim, update, { session });
    };
    if (field === 'stopCommand') await finalize(undefined, true);
    else await guarded(identityOf(row), (session, suppressed) => finalize(session, suppressed));
  }

  async function outcome(id: string, deadline: number) {
    let row = await find(id);
    for (let i = 0; i < 2 && row.command; i++) {
      if (row.owner === 'human' || await isSuppressed(row)) return silence;
      const { state, dueAt, stagedAt } = row.command;
      if (state === 'committed') return reply(accepted(effectOf(row.command), row.lang ?? 'en'));
      if (state === 'rejected') return reply(say('rejected', row.lang ?? 'en'));
      if (!dueAt || dueAt.getTime() >= stagedAt.getTime() + recoveryMs || row.command.attempts >= maxAttempts) break;
      const wait = dueAt.getTime() - Date.now();
      if (wait + 600 >= deadline - Date.now()) break;
      if (wait > 0) await delay(wait);
      await dispatch(id, deadline);
      row = await find(id);
    }
    if (row.owner === 'human' || await isSuppressed(row)) return silence;
    if (row.command?.state === 'committed') return reply(accepted(effectOf(row.command), row.lang ?? 'en'));
    if (row.command?.state === 'rejected') return reply(say('rejected', row.lang ?? 'en'));
    return reply(say('pending', row.lang ?? 'en'));
  }

  async function stop(row: Conversation, lang: Language) {
    const identity = identityOf(row);
    const at = now();
    const text = say('stopped', lang);
    const saved = await guarded(identity, async (session, suppressed) => {
      if (suppressed) return false;
      const current = await conversations.findOne(readQuery(row._id), { session });
      if (!current || current.lifecycle === 'stopped') return false;
      await guards.updateOne({ _id: identity }, { $set: { stopped: true } }, { session });
      await conversations.updateOne({ _id: row._id }, { $set: { lifecycle: 'stopped', lang, stopCommand: staged({ action: 'opt-out', body: {} }, new Date()) },
        $inc: { version: 1 }, $unset: { job: '', proposal: '' },
        $push: { messages: { $each: [agent(text)], $slice: -40 }, timeline: { at, kind: 'stopped' } },
      }, { session });
      // Cancel unsent jobs and queued work. In-flight TMS writes cannot be undone; they never generate a new message after STOP.
      const peers = { space: secrets.space, $or: [{ identity }, { _id: row._id }] };
      await conversations.updateMany({ ...peers, job: { $exists: true } }, { $unset: { job: '' } }, { session });
      await conversations.updateMany({ ...peers, 'command.state': 'queued' },
        { $set: { 'command.state': 'canceled' }, $unset: { 'command.dueAt': '' } }, { session });
      return true;
    });
    if (!saved) return silence;
    // STOP acknowledgment is local; do not wait for the delivery system or imply it accepted the opt-out.
    // The durable worker owns dispatch even if the client disconnects immediately.
    return reply(text);
  }

  async function turn(id: string, text: string, audience?: 'eval' | 'chat') {
    const deadline = Date.now() + 7200;
    const row = await find(id, audience);
    if (await isSuppressed(row)) return silence;
    const { lang, preference } = classifyLanguage(text, row.lang ?? 'en');
    if (isStop(text)) return stop(row, lang);
    const identity = identityOf(row);
    if (row.owner === 'human' || row.lifecycle === 'needs_ops') {
      if (row.kind === 'demo') await guarded(identity, async (session, suppressed) => {
        if (!suppressed) await conversations.updateOne({ ...readQuery(id), lifecycle: { $nin: ['stopped', 'closed'] },
          $or: [{ owner: 'human' }, { lifecycle: 'needs_ops' }] },
          { $push: { messages: { $each: [{ role: 'customer', text }], $slice: -40 } }, $unset: { job: '' } }, { session });
      });
      return silence;
    }
    if (row.lifecycle === 'closed' || (row.resolvedAt && !row.command)) return silence;
    const query = { ...readQuery(id), ...bot, version: row.version === undefined ? { $exists: false as const } : row.version };
    // A reply cancels the silence job before any pincode network check. A worker that won first is already committed.
    if (row.job) {
      const acknowledged = await guarded(identity, async (session, suppressed) => !suppressed &&
        (await conversations.updateOne(query, { $unset: { job: '' } }, { session })).matchedCount === 1);
      if (!acknowledged) return silence;
    }
    const proposal = row.proposal;
    let decision: Decision = preference ? { copy: 'clarify' } : decide(text, lang, row.reason ?? 'CUSTOMER_NOT_REACHABLE', proposal, !!row.redirected, now(), row.knownCity);
    if (row.command && row.command.state !== 'canceled') {
      const effect = effectOf(row.command);
      const repeatBooking = 'effect' in decision && decision.effect.action === 'reattempt' && effect.action === 'reattempt' &&
        decision.effect.body.date === effect.body.date && decision.effect.body.slot === effect.body.slot;
      const changesAddress = effect.action === 'address' && row.command.state === 'rejected' && ('address' in decision || ('copy' in decision && decision.copy === 'address'));
      const linkedReattempt = effect.action === 'address' && row.command.state === 'committed' && 'effect' in decision && decision.effect.action === 'reattempt';
      const safeReply = 'copy' in decision && ['money', 'off', 'abuse', 'handoff'].includes(decision.copy);
      if (!changesAddress && !linkedReattempt && !safeReply) {
        if (preference) await guarded(identity, async (session, suppressed) => {
          if (!suppressed) await conversations.updateOne(query, { $set: { lang }, $inc: { version: 1 }, $unset: { job: '' } }, { session });
        });
        if (row.command.state === 'committed') return (await isSuppressed(row)) ? silence : reply(accepted(effect, lang));
        if (row.command.state === 'rejected') return (await isSuppressed(row)) ? silence : reply(say('rejected', lang));
        if (/^retry[.!]?$/iu.test(text.trim()) || repeatBooking) return outcome(id, deadline);
        return (await isSuppressed(row)) ? silence : reply(say('pending', lang));
      }
    }
    if ('address' in decision) {
      const { address, confirmed } = decision;
      const held: Proposal = { kind: 'address', draft: address, awaiting: false };
      try {
        if (!row.awb || !row.credential) throw new TmsError(null);
        const key = secrets.open(row.credential, row.scope, id);
        const valid = await tms.serviceable(row.scope, key, address.pincode, deadline);
        if (!valid) decision = { copy: 'pin', proposal: { ...held, draft: { ...address, pincode: undefined } } };
        else decision = confirmed ? { effect: { action: 'address', body: address } } : { copy: 'addressConfirm', proposal: { ...held, awaiting: true } };
      } catch { decision = { copy: 'pinWait', proposal: held }; }
    }
    const at = now();
    if ('effect' in decision) {
      const effect = decision.effect;
      const saved = await guarded(identity, async (session, suppressed) => {
        if (suppressed) return false;
        const customer = row.kind === 'demo' ? [{ role: 'customer' as const, text }]
          : effect.action === 'reattempt' ? [{ role: 'customer' as const, text: `${effect.body.date} ${effect.body.slot} (IST)` }] : [];
        const result = await conversations.updateOne(query, {
          $set: { command: staged(effect, new Date()), lang }, $inc: { version: 1 }, $unset: { job: '', proposal: '' },
          $push: { timeline: { at, kind: kind(effect.action, 'queued'), ...bookingOf(effect) },
            ...(customer.length ? { messages: { $each: customer, $slice: -40 } } : {}) },
        }, { session });
        return result.matchedCount === 1;
      });
      if (!saved) { const latest = await find(id); return latest.owner === 'human' || await isSuppressed(latest) ? silence : reply(say('pending', lang)); }
      return outcome(id, deadline);
    }
    if (!('copy' in decision)) throw new EvalError(503, 'conversation_unavailable');
    const info = decision;
    const message = info.proposal?.kind === 'slot'
      ? `${info.proposal.booking.date} · ${slotLabel(info.proposal.booking.slot, lang)} (IST). ${say(info.copy, lang)}`
      : say(info.copy, lang);
    const saved = await guarded(identity, async (session, suppressed) => {
      if (suppressed) return false;
      const result = await conversations.updateOne(query, {
        $set: { lang, ...(info.proposal ? { proposal: info.proposal } : {}), ...(info.end ? { lifecycle: info.end } : {}), ...(info.redirected ? { redirected: true } : {}) },
        $inc: { version: 1 }, $unset: { job: '', ...(info.proposal === null ? { proposal: '' } : {}) },
        $push: { messages: { $each: [...(row.kind === 'demo' ? [{ role: 'customer' as const, text }] : []), agent(message)], $slice: -40 },
          ...(info.end ? { timeline: { at, kind: info.end } } : {}) },
      }, { session });
      if (result.matchedCount && info.end) await conversations.updateOne({ _id: id, 'command.state': 'queued' },
        { $set: { 'command.state': 'canceled' }, $unset: { 'command.dueAt': '' } }, { session });
      return result.matchedCount === 1;
    });
    if (!saved) return silence;
    const latest = await find(id);
    if (latest.owner === 'human' || await isSuppressed(latest)) return silence;
    return reply(message);
  }

  async function recoverJobs() {
    const instant = now();
    const rows = await conversations.find({ space: secrets.space, expiresAt: { $gt: new Date() }, ...bot, 'job.dueAt': { $lte: instant } }).sort({ 'job.dueAt': 1 }).limit(10).toArray();
    for (const row of rows) {
      if (!row.job) continue;
      const { kind: job, dueAt } = row.job;
      await guarded(identityOf(row), async (session, suppressed) => {
        const query = { ...readQuery(row._id), ...bot, 'job.kind': job, 'job.dueAt': dueAt };
        if (suppressed) { await conversations.updateOne(query, { $unset: { job: '' } }, { session }); return; }
        if (job === 'handoff' || instant.getTime() - dueAt.getTime() >= handoffMs) {
          await conversations.updateOne(query, { $set: { lifecycle: 'needs_ops' }, $inc: { version: 1 }, $unset: { job: '' },
            $push: { timeline: { at: instant, kind: 'needs_ops' } } }, { session });
        } else {
          await conversations.updateOne(query, { $set: { job: { kind: 'handoff', dueAt: new Date(instant.getTime() + handoffMs) } },
            $push: { timeline: { at: instant, kind: 'reminder_sent' }, messages: { $each: [agent(say('reminder', row.lang ?? 'en'))], $slice: -40 } } }, { session });
        }
      });
    }
  }

  function demoQuery(): Filter<Conversation> {
    if (!demoScope) throw new EvalError(503, 'demo_not_configured');
    return { kind: 'demo', scope: demoScope, space: secrets.space, expiresAt: { $gt: now() } };
  }
  async function demoCase(id: string) {
    const row = await conversations.findOne({ ...demoQuery(), _id: id });
    if (!row) throw new EvalError(404, 'conversation_not_found');
    return row;
  }
  const business = new Set(['reattempt_committed', 'address_committed', 'prepaid_committed', 'rto_committed', 'human_resolved']);
  const recovery = new Set(['reattempt_committed', 'address_committed', 'prepaid_committed']);
  function opsSummary(row: Conversation, suppressed: boolean) {
    const firstContactAt = row.firstContactAt ?? row.timeline.find(event => event.kind === 'opened')?.at ?? null;
    const outcome = row.timeline.find(event => business.has(event.kind));
    const resolvedAt = row.resolvedAt ?? outcome?.at ?? null;
    const status = suppressed ? 'opted_out' as const : resolvedAt ? 'resolved' as const : row.lifecycle === 'closed' ? 'closed' as const
      : row.lifecycle === 'needs_ops' ? 'needs_ops' as const : 'active' as const;
    return { id: row._id, owner: row.owner ?? 'bot', status, brand: row.brand || 'Unspecified', reason: row.reason || 'UNKNOWN', lang: row.lang ?? 'en',
      version: row.version ?? 0, firstContactAt, resolvedAt, outcome: outcome?.kind ?? null, rescued: row.timeline.some(event => recovery.has(event.kind)),
      ageMinutes: firstContactAt ? Math.max(0, Math.floor((now().getTime() - firstContactAt.getTime()) / 60_000)) : null };
  }
  function opsCommand(command?: Command) {
    if (!command) return null;
    return { action: effectOf(command).action, state: command.state, attempts: command.attempts, stagedAt: command.stagedAt,
      dueAt: command.dueAt ?? null, ...bookingOf(effectOf(command)) };
  }

  return {
    async listOps() {
      // Lifetime demo enrollment is capped at 50 per dedicated credential; no evaluator rows are read here.
      const rows = await conversations.find(demoQuery(), { projection: { messages: 0, notes: 0, awb: 0, credential: 0, proposal: 0, command: 0, stopCommand: 0 } })
        .sort({ firstContactAt: -1, _id: 1 }).limit(50).toArray();
      const blocked = new Set((await guards.find({ _id: { $in: rows.map(identityOf) }, stopped: true }, { projection: { _id: 1 } }).toArray()).map(row => row._id));
      return rows.map(row => opsSummary(row, row.lifecycle === 'stopped' || blocked.has(identityOf(row))));
    },
    async opsDetail(id: string) {
      const row = await demoCase(id);
      return { ...opsSummary(row, await isSuppressed(row)), messages: row.messages, timeline: row.timeline, notes: row.notes ?? [],
        command: opsCommand(row.command), optOut: opsCommand(row.stopCommand) };
    },
    async opsUpdate(id: string, action: OpsAction, version: number, text?: string) {
      const row = await demoCase(id);
      const at = now();
      await guarded(identityOf(row), async (session, suppressed) => {
        const current = await conversations.findOne({ ...demoQuery(), _id: id }, { session });
        if (!current) throw new EvalError(404, 'conversation_not_found');
        // STOP is authoritative even if reconciliation advanced the case version since the operator last loaded it.
        if ((suppressed || current.lifecycle === 'stopped') && action !== 'notes') throw new EvalError(409, 'messages_suppressed');
        if ((current.version ?? 0) !== version) throw new EvalError(409, 'stale_case');
        const human = current.owner === 'human';
        if (action === 'takeover' && (human || current.lifecycle === 'closed')) throw new EvalError(409, 'cannot_take_over');
        if (['release', 'messages', 'resolve'].includes(action) && !human) throw new EvalError(409, 'human_ownership_required');
        if ((action === 'messages' || action === 'resolve') && (current.lifecycle === 'closed' || (current.resolvedAt && !current.command))) throw new EvalError(409, 'case_closed');
        const state = current.command?.state;
        if (action === 'resolve' && (current.resolvedAt || state === 'queued' || state === 'in_flight' || state === 'unknown')) throw new EvalError(409, 'cannot_resolve');
        if ((action === 'messages' || action === 'notes') && (!text || !text.trim() || text.length > 600)) throw new EvalError(400, 'invalid_request');
        const event = { at, kind: ({ takeover: 'takeover', release: 'release', messages: 'human_reply', resolve: 'human_resolved', notes: 'ops_note' } as const)[action] };
        const update: UpdateFilter<Conversation> = { $inc: { version: 1 }, $push: { timeline: event } };
        if (action === 'takeover') {
          update.$set = { owner: 'human', ...(state === 'queued' ? { 'command.state': 'canceled' } : {}) };
          update.$unset = { job: '', proposal: '', ...(state === 'queued' ? { 'command.dueAt': '' } : {}) };
        } else if (action === 'release') {
          update.$set = { owner: 'bot', ...(current.lifecycle === 'needs_ops' ? { lifecycle: 'active' } : {}) };
          update.$unset = { job: '' };
        } else if (action === 'messages') update.$push = { timeline: event, messages: { $each: [{ role: 'human', text: text! }], $slice: -40 } };
        else if (action === 'resolve') { update.$set = { resolvedAt: at }; update.$unset = { job: '', proposal: '' }; }
        else update.$push = { timeline: event, notes: { $each: [{ at, text: text! }], $slice: -30 } };
        const match = { ...demoQuery(), _id: id, version: current.version ?? { $exists: false } };
        if (!(await conversations.updateOne(match, update, { session })).matchedCount) throw new EvalError(409, 'stale_case');
      });
    },
    async start(awb: string, key: string) {
      const scope = secrets.scope(key);
      if (scope === demoScope) throw new EvalError(403, 'dedicated_tenant');
      const deadline = Date.now() + 6500;
      const ndr = await tms.findNdr(scope, awb, key, deadline);
      if (!ndr) throw new EvalError(404, 'ndr_not_found');
      return enroll(ndr, key, 'eval', deadline);
    },
    async enrollDemo(ndr: NdrRow, deadline: number) {
      if (!demoKey) throw new EvalError(503, 'demo_not_configured');
      return enroll(ndr, demoKey, 'demo', deadline);
    },
    turn,
    async botMayReply(id: string) {
      const row = await find(id);
      return row.owner !== 'human' && !(await isSuppressed(row));
    },
    async chat(id: string) {
      const row = await find(id, 'chat');
      const status = await isSuppressed(row) ? 'stopped' : row.lifecycle === 'needs_ops' || row.lifecycle === 'closed' ? row.lifecycle
        : row.command?.state === 'committed' ? effectOf(row.command).action === 'reattempt' ? 'booked' : 'resolved' : row.command?.state === 'rejected' ? 'rejected' : row.command ? 'pending' : 'awaiting_slot';
      return { messages: row.messages, timeline: row.timeline.filter(event => event.kind !== 'ops_note'), status };
    },
    // Internal P2 policy boundary. No HTTP/operator access until P3 authorization and tenant UI are implemented.
    async humanReply(id: string, text: string) {
      const row = await find(id);
      if (!text.trim() || text.length > 600) return false;
      return guarded(identityOf(row), async (session, suppressed) => {
        if (suppressed) return false;
        const result = await conversations.updateOne({ ...readQuery(id), lifecycle: 'needs_ops' },
          { $push: { timeline: { at: now(), kind: 'human_reply' }, messages: { $each: [{ role: 'human', text }], $slice: -40 } } }, { session });
        return result.matchedCount === 1;
      });
    },
    recoverJobs,
    async recover() {
      const instant = new Date();
      for (const field of ['stopCommand', 'command'] as const) {
        const rows = await conversations.find({ space: secrets.space, expiresAt: { $gt: instant }, ...(field === 'command' ? { owner: { $ne: 'human' } } : {}),
          $or: [
            { [`${field}.state`]: 'queued', [`${field}.dueAt`]: { $lte: new Date(instant.getTime() - (field === 'command' ? 1000 : 0)) } },
            { [`${field}.state`]: { $in: ['in_flight', 'unknown'] }, [`${field}.dueAt`]: { $lte: instant } },
          ],
        }, { projection: { _id: 1, [field]: 1, lifecycle: 1 } }).sort({ [`${field}.dueAt`]: 1 }).limit(3).toArray();
        await Promise.all(rows.map(async row => {
          const command = row[field];
          if (!command) return;
          if (command.attempts < maxAttempts && instant.getTime() - command.stagedAt.getTime() < recoveryMs &&
              (field !== 'command' || row.lifecycle === 'active' || row.lifecycle === undefined))
            return dispatch(row._id, Date.now() + 4000, field);
          const effect = effectOf(command);
          await conversations.updateOne({ _id: row._id, [`${field}.state`]: command.state, [`${field}.dueAt`]: command.dueAt }, {
            $set: { [`${field}.state`]: 'unknown' }, $unset: { [`${field}.dueAt`]: '', [`${field}.claim`]: '' },
            ...(command.state !== 'unknown' ? { $push: { timeline: { at: instant, kind: kind(effect.action, 'unknown') } } } : {}),
          });
        }));
      }
    },
    async redactExpired() {
      const cutoff = new Date(Date.now() - leaseMs);
      const rows = await conversations.find({ expiresAt: { $lte: cutoff }, credential: { $exists: true } }, { projection: { _id: 1 } }).limit(50).toArray();
      if (rows.length) await conversations.updateMany({ _id: { $in: rows.map(row => row._id) }, expiresAt: { $lte: cutoff } },
        { $unset: { awb: '', credential: '', command: '', stopCommand: '', proposal: '', job: '', identity: '', notes: '', knownCity: '' }, $set: { messages: [], timeline: [] } });
    },
  };
}
