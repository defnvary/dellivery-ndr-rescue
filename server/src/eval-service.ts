import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Db } from 'mongodb';
import type { evaluatorSecrets, SealedKey } from './eval-secrets.ts';
import type { createEvalTms, ReattemptBody } from './eval-tms.ts';
import { confirmation, opening, parseBooking, pending, rejected, type Booking } from './reschedule.ts';
import { backoff, retryable, TmsError } from './tms.ts';

type Message = { role: 'agent' | 'customer'; text: string };
type TimelineEvent = { at: Date; kind: 'opened' | 'reattempt_queued' | 'reattempt_unknown' | 'reattempt_rejected' | 'reattempt_committed'; booking?: Booking };
type Command = { idempotencyKey: string; body: ReattemptBody; state: 'queued' | 'in_flight' | 'unknown' | 'committed' | 'rejected';
  attempts: number; stagedAt: Date; dueAt?: Date; claim?: string };
type Conversation = { _id: string; space: string; scope: string; caseHash: string; awb?: string; credential?: SealedKey; expiresAt: Date;
  messages: Message[]; timeline: TimelineEvent[]; command?: Command };

export class EvalError extends Error {
  readonly status: number;
  constructor(status: number, code: string) { super(code); this.status = status; }
}

export function evalConversations(db: Db) {
  return db.collection<Conversation>('eval_conversations', { writeConcern: { w: 'majority' } });
}

const token = () => randomBytes(32).toString('base64url');
const seconds = (value: number) => value * 1000;
const leaseMs = seconds(10);
const recoveryMs = seconds(30 * 60);
const maxAttempts = 5;
const agent = (text: string): Message => ({ role: 'agent', text });
const reply = (text: string) => ({ messages: [{ text }] });
const slotOf = ({ date, slot }: Booking): Booking => ({ date, slot });

export function createEvalService({ db, tms, secrets, retentionDays = 7, now = () => new Date() }: {
  db: Db; tms: ReturnType<typeof createEvalTms>; secrets: ReturnType<typeof evaluatorSecrets>; retentionDays?: number; now?: () => Date;
}) {
  const conversations = evalConversations(db);
  async function find(id: string) {
    const row = await conversations.findOne({ _id: id, space: secrets.space, expiresAt: { $gt: new Date() } });
    if (!row) throw new EvalError(404, 'conversation_not_found');
    return row;
  }

  async function dispatch(id: string, deadline: number) {
    const instant = new Date();
    if (deadline - instant.getTime() < 450) return;
    const lease = token();
    const row = await conversations.findOneAndUpdate({ _id: id, space: secrets.space, expiresAt: { $gt: instant },
      'command.state': { $in: ['queued', 'unknown', 'in_flight'] }, 'command.dueAt': { $lte: instant },
      'command.attempts': { $lt: maxAttempts }, 'command.stagedAt': { $gt: new Date(instant.getTime() - recoveryMs) },
    }, { $set: { 'command.state': 'in_flight', 'command.claim': lease, 'command.dueAt': new Date(instant.getTime() + leaseMs) },
      $inc: { 'command.attempts': 1 } }, { returnDocument: 'after' });
    if (!row?.command || !row.awb || !row.credential) return;
    const command = row.command;
    const claim = { _id: id, 'command.claim': lease, 'command.state': 'in_flight' };
    try {
      const key = secrets.open(row.credential, row.scope, id);
      await tms.reattempt(row.scope, row.awb, key, command.idempotencyKey, command.body, deadline);
    } catch (error) {
      const canRetry = retryable(error);
      // A rejection following ambiguity does not disprove an earlier commit.
      const terminal = error instanceof TmsError && !canRetry && command.attempts === 1 && error.status !== 409;
      const next = Math.max(Date.now() + backoff(command.attempts), error instanceof TmsError ? error.retryAt ?? 0 : 0);
      const automatic = canRetry && command.attempts < maxAttempts && next < command.stagedAt.getTime() + recoveryMs;
      await conversations.updateOne(claim, {
        $set: { 'command.state': terminal ? 'rejected' : 'unknown', ...(automatic ? { 'command.dueAt': new Date(next) } : {}) },
        $unset: { 'command.claim': '', ...(!automatic ? { 'command.dueAt': '' as const } : {}) },
        $push: {
          timeline: { at: new Date(), kind: terminal ? 'reattempt_rejected' : 'reattempt_unknown' },
          ...(terminal ? { messages: { $each: [agent(rejected)], $slice: -40 } } : {}),
        },
      });
      return;
    }
    const booking = slotOf(command.body);
    // Confirmation, committed state and event share one conditional Mongo write. A stale lease cannot append them.
    await conversations.updateOne(claim, {
      $set: { 'command.state': 'committed' }, $unset: { 'command.claim': '', 'command.dueAt': '' },
      $push: { messages: { $each: [agent(confirmation(booking))], $slice: -40 },
        timeline: { at: new Date(), kind: 'reattempt_committed', booking } },
    });
  }

  async function outcome(id: string, deadline: number) {
    let row = await find(id);
    for (let i = 0; i < 2 && row.command; i++) {
      const { state, body, dueAt, stagedAt } = row.command;
      if (state === 'committed') return reply(confirmation(body));
      if (state === 'rejected') return reply(rejected);
      if (!dueAt || dueAt.getTime() >= stagedAt.getTime() + recoveryMs || row.command.attempts >= maxAttempts) break;
      const wait = dueAt.getTime() - Date.now();
      if (wait + 600 >= deadline - Date.now()) break;
      if (wait > 0) await delay(wait);
      await dispatch(id, deadline);
      row = await find(id);
    }
    if (row.command?.state === 'committed') return reply(confirmation(row.command.body));
    if (row.command?.state === 'rejected') return reply(rejected);
    return reply(pending);
  }

  return {
    async start(awb: string, key: string) {
      const scope = secrets.scope(key);
      const deadline = Date.now() + seconds(6);
      const ndr = await tms.findNdr(scope, awb, key, deadline);
      if (!ndr) throw new EvalError(404, 'ndr_not_found');
      const caseHash = createHash('sha256').update(`${scope}:${ndr.ndr_id}`).digest('hex');
      const query = { scope, caseHash };
      const saved = await conversations.findOne(query);
      if (saved) {
        if (saved.space !== secrets.space) throw new EvalError(503, 'conversation_unavailable');
        if (saved.expiresAt <= new Date()) throw new EvalError(410, 'conversation_expired');
        return { conversation_id: saved._id, ...reply(opening) };
      }
      if (ndr.status !== 'open') throw new EvalError(404, 'ndr_not_found');
      if (ndr.reason_code !== 'CUSTOMER_NOT_REACHABLE') throw new EvalError(422, 'reason_not_supported');
      if (!(await tms.eligibleShipment(scope, awb, key, deadline))) throw new EvalError(404, 'ndr_not_found');
      const id = token();
      const at = new Date();
      const fresh: Conversation = { _id: id, space: secrets.space, ...query, awb, credential: secrets.seal(key, scope, id),
        expiresAt: new Date(at.getTime() + retentionDays * 86_400_000), messages: [agent(opening)], timeline: [{ at, kind: 'opened' }] };
      const upsert = () => conversations.findOneAndUpdate(query, { $setOnInsert: fresh }, { upsert: true, returnDocument: 'after' });
      const row = await upsert().catch(error => { if (error?.code === 11000) return conversations.findOne(query); throw error; });
      if (!row) throw new EvalError(503, 'conversation_unavailable');
      return { conversation_id: row._id, ...reply(opening) };
    },
    async turn(id: string, text: string) {
      const deadline = Date.now() + seconds(7);
      const row = await find(id);
      if (row.command) {
        // No unrelated input can dispatch a command. An exact repeated request may check/replay the original.
        if (row.command.state === 'committed') return reply(confirmation(row.command.body));
        if (row.command.state === 'rejected') return reply(rejected);
        const match = parseBooking(text, now());
        if (/^retry[.!]?$/i.test(text.trim()) || ('booking' in match && match.booking.date === row.command.body.date && match.booking.slot === row.command.body.slot)) {
          return outcome(id, deadline);
        }
        return reply(pending);
      }
      const result = parseBooking(text, now());
      if ('reply' in result) {
        const saved = await conversations.updateOne({ _id: id, expiresAt: { $gt: new Date() }, command: { $exists: false } },
          { $push: { messages: { $each: [agent(result.reply)], $slice: -40 } } });
        return saved.matchedCount ? reply(result.reply) : reply(pending);
      }
      const at = new Date();
      const booking = result.booking;
      const staged = await conversations.updateOne({ _id: id, expiresAt: { $gt: at }, command: { $exists: false } }, {
        $set: { command: { idempotencyKey: token(), body: { ...booking, note: 'Customer requested a delivery reattempt.' },
          state: 'queued', attempts: 0, stagedAt: at, dueAt: at } },
        $push: { messages: { $each: [{ role: 'customer', text: `${booking.date} ${booking.slot} (IST)` }], $slice: -40 },
          timeline: { at, kind: 'reattempt_queued', booking } },
      });
      if (!staged.matchedCount) return reply(pending); // Concurrent turn owns the single booking.
      return outcome(id, deadline);
    },
    async chat(id: string) {
      const row = await find(id);
      return {
        messages: row.messages, timeline: row.timeline,
        status: row.command?.state === 'committed' ? 'booked' : row.command?.state === 'rejected' ? 'rejected' : row.command ? 'pending' : 'awaiting_slot',
      };
    },
    async recover() {
      const instant = new Date();
      const rows = await conversations.find({ space: secrets.space, expiresAt: { $gt: instant },
        $or: [
          { 'command.state': 'queued', 'command.dueAt': { $lte: new Date(instant.getTime() - 1_000) } },
          { 'command.state': { $in: ['in_flight', 'unknown'] }, 'command.dueAt': { $lte: instant } },
        ],
      }, { projection: { _id: 1, 'command.attempts': 1, 'command.stagedAt': 1, 'command.dueAt': 1, 'command.state': 1 } })
        .sort({ 'command.dueAt': 1 }).limit(3).toArray();
      await Promise.all(rows.map(async row => {
        const command = row.command;
        if (!command) return;
        if (command.attempts < maxAttempts && instant.getTime() - command.stagedAt.getTime() < recoveryMs) {
          return dispatch(row._id, Date.now() + seconds(4));
        }
        // A crashed final attempt stays ambiguous, but no stale lease should look active forever.
        await conversations.updateOne({ _id: row._id, 'command.state': command.state, 'command.dueAt': command.dueAt }, {
          $set: { 'command.state': 'unknown' }, $unset: { 'command.dueAt': '', 'command.claim': '' },
          ...(command.state !== 'unknown' ? { $push: { timeline: { at: instant, kind: 'reattempt_unknown' } } } : {}),
        });
      }));
    },
    async redactExpired() {
      // A small opaque tombstone retains deduplication; no raw NDR, AWB, credential or transcript remains.
      const cutoff = new Date(Date.now() - leaseMs);
      const rows = await conversations.find({ expiresAt: { $lte: cutoff }, credential: { $exists: true } }, { projection: { _id: 1 } }).limit(50).toArray();
      if (rows.length) await conversations.updateMany({ _id: { $in: rows.map(row => row._id) }, expiresAt: { $lte: cutoff } },
        { $unset: { awb: '', credential: '', command: '' }, $set: { messages: [], timeline: [] } });
    },
  };
}
