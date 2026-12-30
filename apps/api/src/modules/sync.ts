import type { FastifyInstance } from 'fastify';
import { deviceMayEmit, eventCatalog, isId, newId, requiresAgeCheck, verifyChain, type EventType, type SyncState } from '@yuhshi/contracts';
import { appendToStream, readStream } from '@yuhshi/db';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { featureOfOp, limitWords } from '../violations';
import { activeLimit, applySafetyOp, blockedEitherWay, isSafetyOp } from './safety';
import { applyCoverOp, applyPictureOp } from './pictures';
import { applyExchangeOp, EXCHANGE_OPS } from './exchanges';
import { applyPassportOp, PASSPORT_OPS } from './passport';
import { applyVideoOp, VIDEO_OPS } from './posts';
import { applyListOp, LIST_OPS } from './lists';
import { applyFeedbackOp, FEEDBACK_OPS } from './feedback';
import { applyRatingOp, RATING_OPS } from './rating';

interface IncomingOp {
  opId?: unknown;
  type?: unknown;
  subject?: unknown;
  occurredAt?: unknown;
  payload?: unknown;
}

export interface OpResult {
  opId: string;
  state: Extract<SyncState, 'delivered' | 'failed' | 'needs-attention'>;
  eventId?: string;
  seq?: number;
  code?: string;
  message?: string;
}

const MAX_OPS = 100;
const MAX_FUTURE_MS = 5 * 60 * 1000;

/**
 * Sync module: devices send their outbox; each operation is applied once only (the op ID is
 * the idempotency key), so retries after a dropped connection never double anything.
 * Devices may only send device-origin events; money, safety decisions and stamps are server-only.
 */
export function syncModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.post<{ Body: { ops?: unknown } }>('/v1/ops', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const ops = req.body?.ops;
      if (!Array.isArray(ops) || ops.length === 0) return fail(reply, 'invalid', 'Send at least one change.', { field: 'ops' });
      if (ops.length > MAX_OPS) return fail(reply, 'invalid', `Send at most ${MAX_OPS} changes at a time.`, { field: 'ops' });
      const results: OpResult[] = [];
      for (const op of ops as IncomingOp[]) results.push(await applyOp(ctx, userId, op));
      return reply.send({ ok: true, results });
    });

    app.get<{ Params: { stream: string } }>('/v1/streams/:stream', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const stream = req.params.stream;
      const events = await readStream(ctx.db, stream);
      // A person may read a stream they wrote to, or their own account stream. Others look like nothing.
      if (stream !== userId && !events.some((e) => e.actor.kind === 'user' && e.actor.id === userId)) {
        return fail(reply, 'notFound', 'There is nothing here.');
      }
      return reply.send({ ok: true, events, chainOk: verifyChain(events).length === 0 });
    });
  };
}

async function applyOp(ctx: AppContext, userId: string, op: IncomingOp): Promise<OpResult> {
  const opId = typeof op.opId === 'string' ? op.opId : '';
  if (!isId(opId, 'operation')) {
    return { opId: String(op.opId ?? ''), state: 'failed', code: 'invalid', message: 'This change has no valid ID.' };
  }
  return ctx.db.transaction(async (tx) => {
    const seen = await tx.query<{ user_id: string; result: OpResult }>('SELECT user_id, result FROM applied_ops WHERE op_id = $1', [opId]);
    if (seen[0]) {
      if (seen[0].user_id !== userId) return { opId, state: 'failed', code: 'conflict', message: 'This change ID is already used.' };
      return seen[0].result;
    }
    const result = await decide(ctx, tx, userId, opId, op);
    // "Needs attention" is not final: once the person has done what was asked (names, age check), the same
    // change is sent again and must be able to go through. Delivered and refused changes are remembered for good.
    if (result.state === 'needs-attention') return result;
    await tx.query('INSERT INTO applied_ops (op_id, user_id, kind, result) VALUES ($1, $2, $3, $4)', [
      opId,
      userId,
      typeof op.type === 'string' ? op.type : 'unknown',
      JSON.stringify(result),
    ]);
    return result;
  });
}

/** Events named in the contract before their server rules exist (none at the moment; video events got theirs in W6). */
export const AWAITING_HANDLER = new Set<string>();

async function decide(ctx: AppContext, tx: Parameters<typeof appendToStream>[0], userId: string, opId: string, op: IncomingOp): Promise<OpResult> {
  const type = typeof op.type === 'string' ? op.type : '';
  if (!(type in eventCatalog)) return { opId, state: 'failed', code: 'invalid', message: 'This kind of change is not known.' };
  if (!deviceMayEmit(type)) return { opId, state: 'failed', code: 'forbidden', message: 'Only YuhShi can make this change.' };
  // Events named in the contract before their server rules exist are refused, so nothing a phone sends with them
  // (a comment's words, say) can reach the permanent log unchecked. Each type leaves this list with its handler.
  if (AWAITING_HANDLER.has(type)) return { opId, state: 'failed', code: 'invalid', message: 'This is not available yet. It comes with an update to YuhShi.' };
  if (requiresAgeCheck(type)) {
    const me = (await tx.query<{ age_checked_at: string | null; real_name: string | null; display_name: string | null }>('SELECT age_checked_at, real_name, display_name FROM users WHERE id = $1', [userId]))[0];
    if (!me?.real_name || !me.display_name) {
      return { opId, state: 'needs-attention', code: 'namesNeeded', message: 'Add your real name and the name people will see. Your real name stays private.' };
    }
    if (!me.age_checked_at) {
      return { opId, state: 'needs-attention', code: 'ageCheckNeeded', message: 'Finish the age check to meet and message people. It takes a minute.' };
    }
  }
  const subject = typeof op.subject === 'string' ? op.subject : '';
  if (!/^[a-z]{2,4}_[0-9A-HJKMNP-TV-Z]{26}$/.test(subject)) return { opId, state: 'failed', code: 'invalid', message: 'This change is not linked to anything.' };
  const occurredAt = typeof op.occurredAt === 'string' ? new Date(op.occurredAt) : new Date(NaN);
  if (Number.isNaN(occurredAt.getTime()) || occurredAt.getTime() > ctx.now().getTime() + MAX_FUTURE_MS) {
    return { opId, state: 'failed', code: 'invalid', message: "This change's time is not right. Check your phone's clock." };
  }
  let payload = (op.payload !== null && typeof op.payload === 'object' && !Array.isArray(op.payload) ? op.payload : {}) as Record<string, unknown>;
  if (isSafetyOp(type)) {
    // Safety changes always go through, even for a paused account: reporting, blocking and appealing are never taken away.
    const refused = await applySafetyOp(ctx, tx, userId, opId, type, subject, payload);
    if (refused) return refused;
  } else {
    const feature = featureOfOp(type);
    const limit = await activeLimit(tx, userId, ctx.now(), feature);
    if (limit && (limit.outcome !== 'limit' || limit.limits !== null || requiresAgeCheck(type))) {
      const when = limit.until ? `until ${limit.until.slice(0, 10)}` : 'now';
      return { opId, state: 'failed', code: 'forbidden', message: feature ? limitWords(limit, feature) : `You can't do this ${when}. Safety in Settings shows why and how to appeal.` };
    }
    if (type === 'profile.picture_set' || type === 'profile.cover_set') {
      const refused = await (type === 'profile.picture_set' ? applyPictureOp : applyCoverOp)(tx, userId, opId, subject, payload, ctx.now());
      if (refused) return refused;
    }
    if (requiresAgeCheck(type)) {
      const other = [payload.to, payload.userId].find((v): v is string => typeof v === 'string' && v.startsWith('usr_'));
      if (other && (await blockedEitherWay(tx, userId, other))) {
        return { opId, state: 'failed', code: 'notFound', message: "This person isn't available." };
      }
    }
    if (EXCHANGE_OPS.has(type)) {
      // A YuhShi: the words of a turn stay in the exchange and never enter the permanent log (G9).
      const r = await applyExchangeOp(ctx, tx, userId, { type, subject, payload, opId });
      if ('refused' in r) return r.refused;
      payload = r.payload;
    }
    if (LIST_OPS.has(type)) {
      // Lists of saved videos: names and which videos stay in the lists, never in the permanent log.
      const r = await applyListOp(ctx, tx as never, userId, { type, subject, payload, opId });
      if ('refused' in r) return r.refused;
      payload = r.payload;
    }
    if (PASSPORT_OPS.has(type)) {
      // YuhPassport: a memory's words and the cover stay with the passport, never in the permanent log.
      const r = await applyPassportOp(tx as never, userId, { type, subject, payload, opId }, ctx.now());
      if ('refused' in r) return r.refused;
      payload = r.payload;
    }
    if (FEEDBACK_OPS.has(type)) {
      // YuhFeedback (B26): the words and stars stay with the feedback, seen only by staff, never in the permanent log.
      const r = await applyFeedbackOp(ctx, tx as never, userId, { type, subject, payload, opId });
      if ('refused' in r) return r.refused;
      payload = r.payload;
    }
    if (RATING_OPS.has(type)) {
      // RATING and Keep up settings: stars, reasons and settings stay with them, never in the permanent log.
      const r = await applyRatingOp(ctx, tx as never, userId, { type, subject, payload, opId });
      if ('refused' in r) return r.refused;
      payload = r.payload;
    }
    if (VIDEO_OPS.has(type)) {
      // YuhGlints and YuhYarns: titles, comments, reactions and Keep up with stay out of the permanent log (L28).
      const r = await applyVideoOp(ctx, tx, userId, { type, subject, payload, opId });
      if ('refused' in r) return r.refused;
      payload = r.payload;
    }
  }
  const event = await appendToStream(tx, subject, {
    id: newId('event', ctx.now().getTime()),
    type: type as EventType,
    occurredAt: occurredAt.toISOString(),
    actor: { kind: 'user', id: userId },
    subject,
    opId,
    payload,
  });
  return { opId, state: 'delivered', eventId: event.id, seq: event.seq };
}
