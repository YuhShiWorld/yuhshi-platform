import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { isCountryCode } from '@yuhshi/geo';
import { countryPack, exchanges, languageCodes } from '@yuhshi/registers';
import { endTwinDays, twinToday } from './world-days';
import { welcomeCircle } from '@yuhshi/registers/welcome-circle';
import { sunriseMeetsSunset } from '@yuhshi/registers/sky';
import { topicName } from '@yuhshi/registers/topics';
import { requireSession, requireUser } from '../auth';
import { requireConfirmed } from '../sign-in';
import { canEditTurn, canRemoveTurn, edits as EDITS, nextChange } from '@yuhshi/registers/edits';
import { comfort, knowEachOther, markFirstMeeting, newHere, sayVideo, videoIn, wantsOf } from './meeting';
import { comfortFits, meeting } from '@yuhshi/registers/meeting';
import { notify } from './notifications';
import { keepFusion, stampsWhenGood } from './passport';
import { award } from './points';
import { awayFor, isAway } from '../kindly';
import { fail, type AppContext } from '../server';
import { activeLimit, blockedEitherWay } from './safety';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { sizeFor } from '@yuhshi/scan';
import { removePhoto, sizeKey, uploadPicture, widths } from './photos';
import type { OpResult } from './sync';
import { intake, videoType } from '../video';
import { storeAudioFile } from './audio-files';
import { media } from '@yuhshi/registers/media';
import { playbackGainDb } from '@yuhshi/loudness';
import { checkSound, matchWords } from './rights';
import { planSwapGame, swapRoundsFor } from '../swap-games';
import { signChoices } from './chat-signs';
import { turnSign, turnSignRoutes } from './turn-signs';
import { giveWing, wingsOf } from '../turn-wings';

/**
 * A YuhShi, the cultural exchange (Master Blueprint sections 6 to 9, 20; registers/exchanges.v1.json).
 * Two people who both asked are paired, oldest first; turns go Share, Try, Switch, Connect without anyone
 * waiting live; the server confirms completion and awards stamps. Turn words never enter the event log.
 */
type Tx = Db;
type Op = { type: string; subject: string; payload: Record<string, unknown>; opId: string };
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const M = exchanges.matching;
const LENGTHS = new Set(exchanges.lengths.map((l) => l.id));
const LIVE_MATCHING = new Set(M.modes.filter((m) => m.status === 'live').map((m) => m.id));
const PROMPTS = new Set(exchanges.prompts.items.map((p) => p.id));
const CARDS = new Set(exchanges.cards);
const ORDER = exchanges.turns.order as Array<[string, string]>;
const OPEN = ['matching', 'asked', 'active'];
/** Time Capsule: one share each, closed for a year (registers/exchanges.v1.json capsule). */
const CAPSULE = exchanges.capsule;
const orderOf = (x: { capsule: boolean }) => (x.capsule ? (CAPSULE.turns as Array<[string, string]>) : ORDER);
/** Still closed: nobody but its writer reads, sees or hears a share. */
const closed = (x: { capsule: boolean; status: string }) => x.capsule && x.status !== 'completed';

interface Row {
  id: string;
  asker_id: string;
  partner_id: string | null;
  asked_to: string | null;
  status: string;
  length: string;
  matching: string;
  prompt: string | null;
  created_at: string | Date;
  matched_at: string | Date | null;
  due_at: string | Date;
  completed_at: string | Date | null;
  merged_into: string | null;
  wanted_country: string | null;
  topic: string | null;
  camera_off: boolean;
  first_meeting: boolean;
  capsule: boolean;
  opens_at: string | Date | null;
  welcome: boolean;
  welcome_thanked_at: string | Date | null;
  twin: string | null;
}

export const EXCHANGE_OPS = new Set(['exchange.requested', 'exchange.accepted', 'exchange.left', 'exchange.turn', 'turn.reacted', 'exchange.feedback', 'consent.given', 'consent.withdrawn']);
const FEEDBACK = new Set(exchanges.feedback.options);
const NEVER_AGAIN = exchanges.feedback.never;
const VIDEO = exchanges.video;

/** The audio type from its bytes: WebM (Opus), Ogg (Opus) or MP4 (AAC). Anything else is refused. */
export function audioType(b: Uint8Array): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
  if (b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53) return 'audio/ogg';
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return 'audio/mp4';
  return null;
}

/** Even volume for a player: the turn-down, and the moment-to-moment levels. */
const loudnessView = (l: { integrated: number | null; shortTerm: number[]; stepSeconds: number } | null) =>
  l ? { integrated: l.integrated, gainDb: playbackGainDb(l.integrated), shortTerm: l.shortTerm, stepSeconds: l.stepSeconds, music: false } : null;

const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const refused = (opId: string, code: string, message: string): OpResult => ({ opId, state: 'failed', code, message });
const unavailable = (opId: string) => refused(opId, 'notFound', "This YuhShi isn't available.");

/** Connected (L26 who-sees, and later messages): a completed exchange or a Mutual Yes, and not blocked. */
export async function areConnected(db: Db, a: string, b: string): Promise<boolean> {
  if (a === b || (await blockedEitherWay(db, a, b))) return false;
  const mutual = await db.query('SELECT 1 FROM keep_in_touch x JOIN keep_in_touch y ON y.user_id = x.other_id AND y.other_id = x.user_id WHERE x.user_id = $1 AND x.other_id = $2', [a, b]);
  if (mutual.length) return true;
  const done = await db.query("SELECT 1 FROM exchanges WHERE status = 'completed' AND ((asker_id = $1 AND partner_id = $2) OR (asker_id = $2 AND partner_id = $1)) LIMIT 1", [a, b]);
  return done.length > 0;
}

export async function mutualYes(db: Db, a: string, b: string): Promise<boolean> {
  const r = await db.query('SELECT 1 FROM keep_in_touch x JOIN keep_in_touch y ON y.user_id = x.other_id AND y.other_id = x.user_id WHERE x.user_id = $1 AND x.other_id = $2', [a, b]);
  return r.length > 0;
}

/** Whether a country lets people meet: open with live partners; any country while testing before launch. */
function countryOpen(ctx: AppContext, country: string | null): boolean {
  if (!country) return false;
  return ctx.environment !== 'live' || countryPack(country).status === 'open';
}

async function countryOf(db: Db, userId: string): Promise<string | null> {
  return (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
}

/**
 * Applies a device change to a YuhShi inside the sync transaction. Returns a refusal, or the payload to keep in the
 * event log (turn words are stored in exchange_turns and left out of the log).
 */
export async function applyExchangeOp(ctx: AppContext, tx: Tx, userId: string, op: Op): Promise<{ refused: OpResult } | { payload: Record<string, unknown> }> {
  const { type, subject, payload, opId } = op;
  const now = ctx.now();
  if (type === 'exchange.requested') {
    if (!isId(subject, 'exchange')) return { refused: refused(opId, 'invalid', 'This YuhShi has no valid ID.') };
    const length = String(payload.length ?? 'classic');
    const matching = String(payload.matching ?? 'explore-unknown');
    const prompt = payload.prompt == null ? null : String(payload.prompt);
    if (!LENGTHS.has(length) || !LIVE_MATCHING.has(matching) || (prompt && !PROMPTS.has(prompt))) return { refused: refused(opId, 'invalid', 'Choose a length and a way to meet from the list.') };
    // ＋ Create, YuhShi mode (owner, 2026-12-09): one chosen country (all 248 equal), a YuhTopic, camera off to start.
    const wanted = payload.country == null ? null : String(payload.country);
    if (wanted !== null && !isCountryCode(wanted)) return { refused: refused(opId, 'invalid', 'Choose a country from the list.') };
    const topic = payload.topic == null ? null : topicName(String(payload.topic));
    if (topic !== null && !topic) return { refused: refused(opId, 'invalid', 'Choose a YuhTopic from the list, or add your own.') };
    const cameraOff = payload.cameraOff === true;
    const capsule = payload.capsule === true;
    if (capsule && matching !== 'passport-friends') return { refused: refused(opId, 'invalid', 'A Time Capsule is for someone you keep in touch with.') };
    if (matching === 'welcome-circle' && !(await newHere(tx as unknown as Db, userId))) return { refused: refused(opId, 'invalid', 'The welcome circle is for people who are new to YuhShi.') };
    // A city twin day (world-days.v1.json): which of the two cities they know is their own word.
    const asked = payload.twin && typeof payload.twin === 'object' ? (payload.twin as { day?: unknown; side?: unknown }) : null;
    const twin = asked && (asked.side === 'a' || asked.side === 'b') && (await twinToday(tx as unknown as Db, String(asked.day ?? ''), now)) ? `${String(asked.day)}:${asked.side}` : null;
    if (asked && !twin) return { refused: refused(opId, 'invalid', 'This city twin day is over, or hasn’t begun.') };
    if (matching === 'shared-curiosity' && !topic) return { refused: refused(opId, 'invalid', 'Choose a YuhTopic first, so you can meet someone who likes it too.') };
    const country = await countryOf(tx, userId);
    if (!country) return { refused: { opId, state: 'needs-attention', code: 'countryNeeded', message: 'Choose the country you live in first, in Language and country.' } };
    if (!countryOpen(ctx, country)) return { refused: refused(opId, 'notOpenYet', 'YuhShis open in your country soon. We will tell you when.') };
    if (wanted !== null && wanted === country) return { refused: refused(opId, 'invalid', 'Choose another country: a YuhShi is with someone in a different country.') };
    const open = await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM exchanges WHERE (asker_id = $1 OR partner_id = $1) AND status = ANY($2)`, [userId, OPEN]);
    if ((open[0]?.n ?? 0) >= M.maxOpenPerPerson) return { refused: refused(opId, 'rateLimited', `You have ${M.maxOpenPerPerson} YuhShis going. Finish or leave one to start another.`) };
    if ((await tx.query('SELECT 1 FROM exchanges WHERE id = $1', [subject])).length) return { refused: refused(opId, 'conflict', 'This YuhShi already exists.') };
    let askedTo: string | null = null;
    if (matching === 'passport-friends') {
      askedTo = typeof payload.to === 'string' ? payload.to : null;
      if (!askedTo || askedTo === userId || !(await mutualYes(tx, userId, askedTo)) || (await blockedEitherWay(tx, userId, askedTo))) return { refused: unavailable(opId) };
    }
    if (matching === 'yuhmeet') {
      // YuhMeet (MVP2): only someone who chose to be shown there, age-checked, in another country, never across a block.
      askedTo = typeof payload.to === 'string' ? payload.to : null;
      const t = askedTo ? (await tx.query<{ meet_visible: boolean; age_checked_at: string | null; country: string | null; frozen_at: string | null }>('SELECT meet_visible, age_checked_at, country, frozen_at FROM users WHERE id = $1', [askedTo]))[0] : undefined;
      if (!askedTo || askedTo === userId || !t?.meet_visible || !t.age_checked_at || t.frozen_at || (await blockedEitherWay(tx, userId, askedTo))) return { refused: unavailable(opId) };
      if (t.country === country) return { refused: refused(opId, 'invalid', 'A YuhShi is with someone in a different country. Ask them through YuhConnect once you are connected.') };
    }
    const due = new Date(now.getTime() + (askedTo ? M.offerHours : M.matchingHours) * HOUR);
    await tx.query(
      `INSERT INTO exchanges (id, asker_id, status, length, matching, prompt, asked_to, created_at, due_at, wanted_country, topic, camera_off, capsule, twin) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [subject, userId, askedTo ? 'asked' : 'matching', length, matching, prompt, askedTo, now.toISOString(), due.toISOString(), askedTo ? null : wanted, topic, cameraOff, capsule, askedTo ? null : twin],
    );
    return { payload: { length, matching, ...(prompt ? { prompt } : {}), ...(askedTo ? { to: askedTo } : {}), ...(wanted && !askedTo ? { country: wanted } : {}), ...(topic ? { topic } : {}), ...(cameraOff ? { cameraOff } : {}), ...(capsule ? { capsule } : {}) } };
  }

  if ((type === 'consent.given' || type === 'consent.withdrawn') && payload.about === 'save') {
    // Create and Save (L27): only the sender of a turn decides whether the other person may save it.
    const x = await exchangeFor(tx, String(payload.exchangeId ?? ''));
    const step = String(payload.step ?? '');
    if (!x || (x.asker_id !== userId && x.partner_id !== userId)) return { refused: unavailable(opId) };
    const r = await tx.query('UPDATE exchange_turns SET save_ok = $4 WHERE exchange_id = $1 AND user_id = $2 AND step = $3 RETURNING step', [x.id, userId, step, type === 'consent.given']);
    if (!r.length) return { refused: refused(opId, 'invalid', 'This turn is not yours.') };
    return { payload: { about: 'save', exchangeId: x.id, step } };
  }

  if ((type === 'consent.given' || type === 'consent.withdrawn') && payload.about === meeting.video.consent) {
    // Video between two people who don't know each other yet needs both to say yes (registers/meeting.v1.json).
    const x = await exchangeFor(tx, String(payload.exchangeId ?? ''));
    const other = x ? (x.asker_id === userId ? x.partner_id : x.partner_id === userId ? x.asker_id : null) : null;
    if (!x || !other || (await blockedEitherWay(tx, userId, other))) return { refused: unavailable(opId) };
    const no = await sayVideo(tx as unknown as Db, x, userId, type === 'consent.given', now);
    return no ? { refused: refused(opId, 'conflict', no) } : { payload: { about: payload.about, exchangeId: x.id } };
  }

  if (type === 'consent.given' || type === 'consent.withdrawn') {
    if (payload.about !== exchanges.connect.consent) return { refused: refused(opId, 'invalid', 'This kind of yes is not known.') };
    const x = await exchangeFor(tx, String(payload.exchangeId ?? ''));
    const other = x ? (x.asker_id === userId ? x.partner_id : x.partner_id === userId ? x.asker_id : null) : null;
    if (!x || !other) return { refused: unavailable(opId) };
    if (type === 'consent.withdrawn') {
      await tx.query('DELETE FROM keep_in_touch WHERE user_id = $1 AND other_id = $2', [userId, other]);
      return { payload: { about: payload.about, exchangeId: x.id } };
    }
    if (x.status !== 'completed') return { refused: refused(opId, 'conflict', 'You can say yes to keeping in touch once both of you have taken your turns.') };
    if (await blockedEitherWay(tx, userId, other)) return { refused: unavailable(opId) };
    await tx.query('INSERT INTO keep_in_touch (user_id, other_id, exchange_id, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [userId, other, x.id, now.toISOString()]);
    // Both said yes: a YuhConnect connection earns each of them YuhPoints once (registers/points.v1.json).
    if (await mutualYes(tx, userId, other)) {
      await award(tx as unknown as Db, userId, 'connect-accepted', other, now);
      await award(tx as unknown as Db, other, 'connect-accepted', userId, now);
    }
    return { payload: { about: payload.about, exchangeId: x.id } };
  }

  if (type === 'exchange.feedback') {
    // Private: written to the person's own stream without the choices; the other person never sees it.
    if (subject !== userId) return { refused: refused(opId, 'invalid', 'This feedback is not linked to you.') };
    const f = await exchangeFor(tx, String(payload.exchangeId ?? ''));
    const about = f ? (f.asker_id === userId ? f.partner_id : f.partner_id === userId ? f.asker_id : null) : null;
    if (!f || !about) return { refused: unavailable(opId) };
    const choices = Array.isArray(payload.choices) ? [...new Set(payload.choices.filter((c): c is string => typeof c === 'string' && FEEDBACK.has(c)))] : [];
    if (!choices.length) return { refused: refused(opId, 'invalid', 'Choose at least one.') };
    await tx.query(
      'INSERT INTO exchange_feedback (exchange_id, user_id, about_id, choices, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (exchange_id, user_id) DO UPDATE SET choices = $4, at = $5',
      [f.id, userId, about, choices, now.toISOString()],
    );
    await stampsWhenGood(tx as unknown as Db, f, now);
    return { payload: {} };
  }

  const x = await exchangeFor(tx, subject);
  if (!x) return { refused: unavailable(opId) };
  const mine = x.asker_id === userId || x.partner_id === userId || x.asked_to === userId;
  if (!mine) return { refused: unavailable(opId) };

  if (type === 'exchange.left') {
    if (!OPEN.includes(x.status) && x.status !== 'sealed') return { payload: {} };
    await tx.query("UPDATE exchanges SET status = 'ended', ended_at = $2, ended_by = $3 WHERE id = $1", [x.id, now.toISOString(), userId]);
    return { payload: {} };
  }

  const other = x.asker_id === userId ? (x.partner_id ?? x.asked_to) : x.asker_id;
  if (other && (await blockedEitherWay(tx, userId, other))) return { refused: unavailable(opId) };

  if (type === 'turn.reacted') {
    // The YuhShi's log never says which one (registers/turn-wings.v1.json).
    const r = await giveWing(tx, { exchangeId: x.id, status: x.status, userId, otherId: other, payload, now });
    return 'refused' in r ? { refused: refused(opId, 'invalid', r.refused) } : { payload: {} };
  }

  if (type === 'exchange.accepted') {
    if (x.status !== 'asked' || x.asked_to !== userId) return { refused: unavailable(opId) };
    if (!countryOpen(ctx, await countryOf(tx, userId))) return { refused: refused(opId, 'notOpenYet', 'YuhShis open in your country soon. We will tell you when.') };
    await tx.query("UPDATE exchanges SET status = 'active', partner_id = $2, matched_at = $3, due_at = $4 WHERE id = $1", [x.id, userId, now.toISOString(), new Date(now.getTime() + (x.capsule ? CAPSULE.fillDays * DAY : M.turnHours * HOUR)).toISOString()]);
    await markFirstMeeting(tx as unknown as Db, x.id, x.asker_id, userId);
    return { payload: {} };
  }

  if (type === 'exchange.turn') {
    if (x.status !== 'active') return { refused: refused(opId, 'conflict', x.status === 'completed' ? 'This YuhShi is finished.' : "This YuhShi isn't going any more.") };
    const step = String(payload.step ?? '');
    const role = x.asker_id === userId ? 'asker' : 'partner';
    const at = orderOf(x).findIndex(([r, s]) => r === role && s === step);
    if (at < 0) return { refused: refused(opId, 'invalid', 'This step is not known.') };
    const words = typeof payload.words === 'string' ? payload.words.trim() : '';
    const card = typeof payload.card === 'string' && CARDS.has(payload.card) ? payload.card : null;
    // A photo or sound file must be this person's own, uploaded to this exchange, and not refused.
    const photo = typeof payload.photo === 'string' ? payload.photo : null;
    const voice = typeof payload.voice === 'string' ? payload.voice : null;
    const video = typeof payload.video === 'string' ? payload.video : null;
    if (photo && !(await tx.query("SELECT 1 FROM profile_photos WHERE id = $1 AND user_id = $2 AND exchange_id = $3 AND status IN ('checking', 'held', 'shown')", [photo, userId, x.id])).length) {
      return { refused: refused(opId, 'invalid', "This photo can't be used. Choose another one.") };
    }
    // The sound slot carries a sound file (registers/media.v1.json audioFile); there are no voice notes.
    if (voice && !(await tx.query("SELECT 1 FROM media_items WHERE id = $1 AND owner_id = $2 AND exchange_id = $3 AND kind = 'audio' AND deleted_at IS NULL", [voice, userId, x.id])).length) {
      return { refused: refused(opId, 'invalid', "This sound file can't be used. Choose it again.") };
    }
    // A video must be this person's own, for this exchange, and not refused; the other person sees it once shown.
    if (video && !(await tx.query("SELECT 1 FROM media_items WHERE id = $1 AND owner_id = $2 AND exchange_id = $3 AND kind = 'video' AND status IN ('checking', 'held', 'shown') AND deleted_at IS NULL", [video, userId, x.id])).length) {
      return { refused: refused(opId, 'invalid', "This video can't be used. Record or choose it again.") };
    }
    // Never video as first contact (E6), except in sign language, which is a person's words.
    if (video && payload.signed !== true && (await videoIn(tx as unknown as Db, x, userId)) !== 'open') {
      return { refused: refused(opId, 'conflict', 'Video opens here once you have both said yes to it. Your words, photos and sound files can go now.') };
    }
    if (x.capsule && payload.game) return { refused: refused(opId, 'invalid', 'Games are for a YuhShi that goes on now.') };
    // A turn taken as a Swap Game (registers/swap-games.v1.json): its clue or guess, kept beside the turn.
    const game = await planSwapGame(tx, { exchangeId: x.id, length: x.length, userId, otherId: role === 'asker' ? x.partner_id : x.asker_id, step, game: payload.game, words, photo, voice, video, now });
    if ('refused' in game) return { refused: refused(opId, 'invalid', game.refused) };
    if (!words && !card && !photo && !voice && !video && !game.guessed) return { refused: refused(opId, 'invalid', 'Write something, add a photo, video or sound file, or choose a card.') };
    if (words.length > exchanges.turns.textMaxChars) return { refused: refused(opId, 'invalid', `Keep it under ${exchanges.turns.textMaxChars} characters.`) };
    const done = await tx.query<{ user_id: string; step: string }>('SELECT user_id, step FROM exchange_turns WHERE exchange_id = $1', [x.id]);
    const has = (r: string, s: string) => done.some((t) => t.step === s && t.user_id === (r === 'asker' ? x.asker_id : x.partner_id));
    if (has(role, step)) return { payload: { step } };
    // Each step waits for the one it answers: a try needs the other person's share.
    const needs = x.capsule ? null : step === 'try' ? [role === 'asker' ? 'partner' : 'asker', 'share'] : role === 'partner' ? ['asker', 'share'] : null;
    if (needs && !has(needs[0]!, needs[1]!)) return { refused: refused(opId, 'conflict', 'Wait for their share first. We will tell you when it arrives.') };
    await tx.query('INSERT INTO exchange_turns (exchange_id, user_id, step, words, card, created_at, delete_after, photo_id, media_id, save_ok, video_id, signed) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)', [
      x.id,
      userId,
      step,
      words || null,
      card,
      now.toISOString(),
      new Date(now.getTime() + exchanges.retention.turnDays * DAY).toISOString(),
      photo,
      voice,
      payload.saveOk === true,
      video,
      // Sign language (L4 any mode): a video turn the person marks as signed.
      !!video && payload.signed === true,
    ]);
    await game.save(tx);
    // The other person hears about the new turn (their notification settings decide).
    const them = role === 'asker' ? x.partner_id : x.asker_id;
    if (them) await notify(tx, { userId: them, kind: 'turn', subject: x.id, actorId: userId, link: { exchangeId: x.id }, now });
    if (done.length + 1 >= orderOf(x).length) await (x.capsule ? seal(tx, x, now) : complete(ctx, tx, x, now));
    else if (!x.capsule) await tx.query('UPDATE exchanges SET due_at = $2 WHERE id = $1', [x.id, new Date(now.getTime() + M.turnHours * HOUR).toISOString()]);
    return { payload: { step } };
  }
  return { refused: refused(opId, 'invalid', 'This kind of change is not known.') };
}

/** Sends a stored video privately, in the parts a player asks for (to start quickly and to seek). */
export function sendVideo(req: FastifyRequest, reply: FastifyReply, file: { bytes: Uint8Array; contentType: string }) {
  reply.header('content-type', file.contentType).header('cache-control', 'private, no-store').header('x-robots-tag', 'noindex').header('accept-ranges', 'bytes');
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
  const total = file.bytes.length;
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    if (start >= total || start > end) return reply.status(416).header('content-range', `bytes */${total}`).send();
    return reply.status(206).header('content-range', `bytes ${start}-${end}/${total}`).send(Buffer.from(file.bytes.subarray(start, end + 1)));
  }
  return reply.send(Buffer.from(file.bytes));
}

/** Adding pictures and videos waits while a person reviews an escalated picture or video of this account. */
export async function pausedForReview(db: Db, userId: string): Promise<boolean> {
  const p = await db.query("SELECT 1 FROM profile_photos WHERE user_id = $1 AND status = 'escalated' UNION ALL SELECT 1 FROM media_items WHERE owner_id = $1 AND status = 'escalated' UNION ALL SELECT 1 FROM video_posts WHERE owner_id = $1 AND status = 'escalated' LIMIT 1", [userId]);
  return p.length > 0;
}

/** A turn can't be removed once the other person has reported this YuhShi or its writer: the report keeps its evidence. */
async function turnsReported(db: Db, exchangeId: string, writerId: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM reports WHERE target_id = $2 AND (subject_id = $1 OR subject_id = $2) LIMIT 1', [exchangeId, writerId])).length > 0;
}

async function turnFor(db: Db, exchangeId: string, userId: string, step: string) {
  return (await db.query<{ words: string | null; created_at: string | Date; edits: number; opened_at: string | Date | null; removed_at: string | Date | null }>('SELECT words, created_at, edits, opened_at, removed_at FROM exchange_turns WHERE exchange_id = $1 AND user_id = $2 AND step = $3', [exchangeId, userId, step]))[0] ?? null;
}

async function exchangeFor(db: Db, id: string): Promise<Row | null> {
  if (!isId(id, 'exchange')) return null;
  const r = (await db.query<Row>('SELECT * FROM exchanges WHERE id = $1', [id]))[0];
  if (!r) return null;
  // A request that was paired into an older one leads to that one.
  return r.merged_into ? exchangeFor(db, r.merged_into) : r;
}

/** The server confirms a completed YuhShi and keeps its Fusion Moment. The stamps come once both have said it was good (E5, `stampsWhenGood`). */
async function complete(ctx: AppContext, tx: Tx, x: Row, now: Date) {
  await tx.query("UPDATE exchanges SET status = 'completed', completed_at = $2 WHERE id = $1", [x.id, now.toISOString()]);
  await appendToStream(tx, x.id, { id: newId('event', now.getTime()), type: 'exchange.completed', occurredAt: now.toISOString(), actor: { kind: 'server', id: 'social' }, subject: x.id, payload: {} });
  await keepFusion(tx as unknown as Db, x, now);
}

/** Both shares are in: the Time Capsule is closed for both until the same day a year later. */
async function seal(tx: Tx, x: Row, now: Date) {
  const opens = new Date(now);
  opens.setUTCFullYear(opens.getUTCFullYear() + CAPSULE.years);
  await tx.query("UPDATE exchanges SET status = 'sealed', opens_at = $2, due_at = $2 WHERE id = $1", [x.id, opens.toISOString()]);
  await tx.query('UPDATE exchange_turns SET delete_after = $2 WHERE exchange_id = $1', [x.id, new Date(opens.getTime() + CAPSULE.keepDaysAfterOpening * DAY).toISOString()]);
}

/** Opens every Time Capsule whose day has come (hourly). One between two people who blocked each other since just ends. */
export async function openCapsules(ctx: AppContext): Promise<number> {
  const now = ctx.now();
  let opened = 0;
  for (const x of await ctx.db.query<Row>("SELECT * FROM exchanges WHERE status = 'sealed' AND opens_at <= $1 ORDER BY opens_at LIMIT 200", [now.toISOString()])) {
    await ctx.db.transaction(async (tx) => {
      if (!(await tx.query("SELECT 1 FROM exchanges WHERE id = $1 AND status = 'sealed' FOR UPDATE", [x.id])).length) return;
      if (await blockedEitherWay(tx, x.asker_id, x.partner_id!)) return void (await tx.query("UPDATE exchanges SET status = 'ended', ended_at = $2 WHERE id = $1", [x.id, now.toISOString()]));
      await complete(ctx, tx, x, now);
      for (const [to, from] of [[x.asker_id, x.partner_id!], [x.partner_id!, x.asker_id]] as const) await notify(tx, { userId: to, kind: 'capsule-open', subject: x.id, actorId: from, link: { exchangeId: x.id }, now });
      opened++;
    });
  }
  return opened;
}

/**
 * Pairs waiting requests, oldest first (every minute). Never blocked people, the same person twice in repeatDays, the
 * same country, or anyone under a limit; Explore the unknown prefers a country the asker has no stamp for yet.
 */
export async function pairExchanges(ctx: AppContext): Promise<{ paired: number }> {
  const now = ctx.now();
  await endTwinDays(ctx);
  // Nobody from the Welcome Circle could within a day: found the usual way.
  await ctx.db.query("UPDATE exchanges SET matching = 'surprise-me' WHERE status = 'matching' AND matching = 'welcome-circle' AND created_at <= $1", [new Date(now.getTime() - welcomeCircle.newPerson.waitHours * HOUR).toISOString()]);
  const waiting = await ctx.db.query<Row & { country: string | null; languages: string[] }>(
    "SELECT x.*, u.country, u.languages FROM exchanges x JOIN users u ON u.id = x.asker_id WHERE x.status = 'matching' AND x.matching <> 'welcome-circle' AND x.due_at > $1 ORDER BY x.created_at, x.id",
    [now.toISOString()],
  );
  const taken = new Set<string>();
  let paired = 0;
  for (const r of waiting) {
    if (taken.has(r.id) || !countryOpen(ctx, r.country) || (await activeLimit(ctx.db, r.asker_id, now, 'meet'))) continue;
    const stamps = new Set((await ctx.db.query<{ country: string }>('SELECT country FROM passport_stamps WHERE user_id = $1', [r.asker_id])).map((s) => s.country));
    const eligible: Array<Row & { country: string | null; languages: string[] }> = [];
    for (const s of waiting) {
      if (s.id === r.id || taken.has(s.id) || s.asker_id === r.asker_id || !s.country || s.country === r.country || !countryOpen(ctx, s.country)) continue;
      if (await blockedEitherWay(ctx.db, r.asker_id, s.asker_id)) continue;
      // Neither meets again by chance someone they don't want to be reminded of.
      if ((await isAway(ctx.db, r.asker_id, s.asker_id)) || (await isAway(ctx.db, s.asker_id, r.asker_id))) continue;
      if (await activeLimit(ctx.db, s.asker_id, now, 'meet')) continue;
      const recent = await ctx.db.query(
        'SELECT 1 FROM exchanges WHERE matched_at > $3 AND ((asker_id = $1 AND partner_id = $2) OR (asker_id = $2 AND partner_id = $1)) LIMIT 1',
        [r.asker_id, s.asker_id, new Date(now.getTime() - M.repeatDays * DAY).toISOString()],
      );
      if (recent.length) continue;
      // Never again after "uncomfortable" or a safety concern, either way.
      const never = await ctx.db.query(
        'SELECT 1 FROM exchange_feedback WHERE ((user_id = $1 AND about_id = $2) OR (user_id = $2 AND about_id = $1)) AND choices && $3 LIMIT 1',
        [r.asker_id, s.asker_id, NEVER_AGAIN],
      );
      if (never.length) continue;
      // A chosen country: each side that chose one only meets someone living there.
      if ((r.wanted_country && s.country !== r.wanted_country) || (s.wanted_country && r.country !== s.wanted_country)) continue;
      // A city twin day: someone who knows one city meets someone who knows the other, on the same day's pairing.
      if ((r.twin || s.twin) && !(r.twin && s.twin && r.twin !== s.twin && r.twin.split(':')[0] === s.twin.split(':')[0])) continue;
      // Shared language: whoever asked for it needs a language both people show.
      if ((r.matching === 'shared-language' || s.matching === 'shared-language') && !r.languages.some((l) => s.languages.includes(l))) continue;
      // Shared curiosity: whoever asked for it meets someone who asked about the same YuhTopic.
      if ((r.matching === 'shared-curiosity' || s.matching === 'shared-curiosity') && (!r.topic || r.topic.toLowerCase() !== s.topic?.toLowerCase())) continue;
      // Sunrise and sunset: whoever asked for it meets someone about half a day away, by country alone.
      if ((r.matching === 'sunrise-sunset' || s.matching === 'sunrise-sunset') && !sunriseMeetsSunset(r.country, s.country, now)) continue;
      // Private comfort choices, both ways: the same gender, and subjects someone would rather skip.
      if (!comfortFits(await wantsOf(ctx, r.asker_id, r.prompt), await wantsOf(ctx, s.asker_id, s.prompt))) continue;
      eligible.push(s);
    }
    const s = (r.matching === 'explore-unknown' ? eligible.find((e) => !stamps.has(e.country!)) : undefined) ?? eligible[0];
    if (!s) continue;
    await ctx.db.transaction(async (tx) => {
      const due = new Date(now.getTime() + M.turnHours * HOUR).toISOString();
      await tx.query("UPDATE exchanges SET status = 'active', partner_id = $2, matched_at = $3, due_at = $4 WHERE id = $1 AND status = 'matching'", [r.id, s.asker_id, now.toISOString(), due]);
      await markFirstMeeting(tx as unknown as Db, r.id, r.asker_id, s.asker_id);
      await tx.query("UPDATE exchanges SET status = 'paired', merged_into = $2, ended_at = $3 WHERE id = $1 AND status = 'matching'", [s.id, r.id, now.toISOString()]);
      await appendToStream(tx, r.id, { id: newId('event', now.getTime()), type: 'exchange.matched', occurredAt: now.toISOString(), actor: { kind: 'server', id: 'social' }, subject: r.id, payload: { from: [r.id, s.id] } });
    });
    taken.add(r.id).add(s.id);
    paired++;
  }
  return { paired };
}

/** Ends requests and exchanges past their time without blame, and removes turn words after 90 days (hourly). */
export async function expireExchanges(ctx: AppContext): Promise<{ ended: number; wordsRemoved: number }> {
  await openCapsules(ctx);
  const now = ctx.now().toISOString();
  const ended = await ctx.db.query<{ id: string }>("UPDATE exchanges SET status = 'expired', ended_at = $1 WHERE status = ANY($2) AND due_at <= $1 RETURNING id", [now, OPEN]);
  for (const e of ended) {
    await ctx.db.transaction((tx) => appendToStream(tx, e.id, { id: newId('event', ctx.now().getTime()), type: 'exchange.expired', occurredAt: now, actor: { kind: 'server', id: 'social' }, subject: e.id, payload: {} }));
  }
  const removed = await ctx.db.query<{ exchange_id: string }>(
    `UPDATE exchange_turns t SET words = NULL, card = NULL, photo_id = NULL, media_id = NULL, video_id = NULL FROM exchanges x
      WHERE x.id = t.exchange_id AND t.delete_after <= $1 AND (t.words IS NOT NULL OR t.card IS NOT NULL OR t.photo_id IS NOT NULL OR t.media_id IS NOT NULL OR t.video_id IS NOT NULL)
        AND NOT (x.kept_by @> ARRAY[x.asker_id, x.partner_id]) RETURNING t.exchange_id`,
    [now],
  );
  // Exchange photos (used in a turn or not) go after 90 days too, unless both people keep the exchange (G9).
  const photosDue = await ctx.db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>(
    `SELECT p.id, p.user_id, p.file_key, p.sizes FROM profile_photos p JOIN exchanges x ON x.id = p.exchange_id
      WHERE p.kind = 'exchange' AND p.status <> 'escalated' AND p.created_at <= $1 AND (NOT x.capsule OR x.status = 'ended' OR x.status = 'expired' OR x.completed_at <= $1) AND NOT (x.kept_by @> ARRAY[x.asker_id, x.partner_id])`,
    [new Date(ctx.now().getTime() - exchanges.retention.turnDays * DAY).toISOString()],
  );
  for (const ph of photosDue) await removePhoto(ctx, ph);
  return { ended: ended.length, wordsRemoved: removed.length };
}

async function person(db: Db, id: string) {
  const p = (await db.query<{ display_name: string | null; country: string | null; name: string | null }>(
    "SELECT u.display_name, u.country, n.name FROM users u LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE u.id = $1",
    [id],
  ))[0];
  // Never the real name (L19).
  return { userId: id, displayName: p?.display_name ?? null, username: p?.name ?? null, country: p?.country ?? null };
}

export function exchangesModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // Message signs in YuhTurns: what the other person is doing now, and the sign on your newest turn.
    turnSignRoutes(app, ctx, (id) => exchangeFor(ctx.db, id));
    app.get('/v1/exchanges', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const since = new Date(ctx.now().getTime() - 30 * DAY).toISOString();
      const rows = await ctx.db.query<Row>(
        `SELECT * FROM exchanges WHERE (asker_id = $1 OR partner_id = $1 OR (asked_to = $1 AND status = 'asked'))
           AND status <> 'paired' AND (status = ANY($2) OR status = 'sealed' OR coalesce(completed_at, ended_at, created_at) > $3) ORDER BY created_at DESC LIMIT 50`,
        [userId, OPEN, since],
      );
      const out = [];
      const away = await awayFor(ctx.db, userId);
      // This device now has the other person's turns: their writer sees Received (registers/chat.v1.json signs).
      if (rows.length) await ctx.db.query('UPDATE exchange_turns SET received_at = $3 WHERE exchange_id = ANY($1) AND user_id <> $2 AND received_at IS NULL', [rows.filter((r) => !closed(r)).map((r) => r.id), userId, ctx.now().toISOString()]);
      for (const x of rows) {
        const role = x.asker_id === userId ? 'asker' : 'partner';
        const otherId = role === 'asker' ? (x.partner_id ?? x.asked_to) : x.asker_id;
        const blocked = otherId ? await blockedEitherWay(ctx.db, userId, otherId) : false;
        const turns = blocked
          ? []
          : await ctx.db.query<{ user_id: string; step: string; words: string | null; card: string | null; created_at: string | Date; edits: number; opened_at: string | Date | null; received_at: string | Date | null; removed_at: string | Date | null; photo_id: string | null; photo_status: string | null; media_id: string | null; save_ok: boolean; video_id: string | null; video_status: string | null; seconds: number | null; width: number | null; height: number | null; signed: boolean; video_loudness: { integrated: number | null; shortTerm: number[]; stepSeconds: number } | null; voice_loudness: { integrated: number | null; shortTerm: number[]; stepSeconds: number } | null; voice_kind: string | null; voice_seconds: number | null }>(
              `SELECT t.user_id, t.step, t.words, t.card, t.created_at, t.edits, t.opened_at, t.received_at, t.removed_at, t.photo_id, p.status AS photo_status, t.media_id, t.save_ok,
                      t.video_id, v.status AS video_status, v.seconds, v.width, v.height, t.signed, v.loudness AS video_loudness, a.loudness AS voice_loudness, a.kind AS voice_kind, a.seconds AS voice_seconds
                 FROM exchange_turns t LEFT JOIN profile_photos p ON p.id = t.photo_id LEFT JOIN media_items v ON v.id = t.video_id LEFT JOIN media_items a ON a.id = t.media_id
                WHERE t.exchange_id = $1 ORDER BY t.created_at`,
              [x.id],
            );
        const wing = await wingsOf(ctx.db, x);
        // First meetings: where video stands, and whether what they send stays covered until a tap.
        const known = otherId && x.partner_id && !blocked ? await knowEachOther(ctx.db, userId, otherId, x.id) : false;
        const video = blocked || x.status !== 'active' ? 'open' : await videoIn(ctx.db, x, userId);
        const covered = !known && (await comfort(ctx.db, userId)).cover;
        const has = (r: string, s: string) => turns.some((t) => t.step === s && t.user_id === (r === 'asker' ? x.asker_id : x.partner_id));
        const mineDone = orderOf(x).filter(([r]) => r === role).every(([r, s]) => has(r, s));
        const next =
          x.status !== 'active' || mineDone
            ? null
            : x.capsule
              ? 'share'
              : role === 'asker'
              ? !has('asker', 'share') ? 'share' : has('partner', 'share') ? 'try' : null
              : has('asker', 'share') ? (!has('partner', 'try') ? 'try' : 'share') : null;
        const reportedHere = otherId ? await turnsReported(ctx.db, x.id, userId) : false;
        // Read shows only when both people share Read; it works both ways, like YuhChat's.
        const shareRead = otherId && !blocked ? [...(await signChoices(ctx.db, [userId, otherId])).values()].every((c) => c.read) : false;
        const yes = otherId ? (await ctx.db.query<{ user_id: string }>('SELECT user_id FROM keep_in_touch WHERE (user_id = $1 AND other_id = $2) OR (user_id = $2 AND other_id = $1)', [userId, otherId])).map((k) => k.user_id) : [];
        out.push({
          id: x.id,
          status: blocked ? 'unavailable' : x.status,
          // Someone they don't want to be reminded of: it stays here, without a mark on YuhWorld or a card on YuhHome.
          ...(otherId && away.has(otherId) ? { away: true } : {}),
          role: x.status === 'asked' && x.asked_to === userId ? 'invited' : role,
          length: x.length,
          matching: x.matching,
          prompt: x.prompt,
          country: x.wanted_country ?? null,
          topic: x.topic ?? null,
          cameraOff: x.camera_off === true,
          // A Time Capsule: when it opens, and whether the other person's share is in. Never what it is.
          // A volunteer of the Welcome Circle is one of the two (welcome-circle.v1.json).
          welcome: x.welcome ? { mine: role === 'partner', thanked: x.welcome_thanked_at !== null } : null,
          capsule: x.capsule ? { opensAt: iso(x.opens_at), theirsIn: turns.some((t) => t.user_id !== userId) } : null,
          createdAt: iso(x.created_at),
          dueAt: iso(x.due_at),
          completedAt: iso(x.completed_at),
          partner: otherId && !blocked && x.status !== 'matching' ? await person(ctx.db, otherId) : null,
          turns: turns.filter((t) => !closed(x) || t.user_id === userId).map((t) => ({
            by: t.user_id === userId ? 'me' : 'them',
            step: t.step,
            // Exchange-turn rules (owner, 2026-12-09): your own turn's edit time while unopened, whether it can still be
            // removed, and "Turn removed" for both people.
            removed: !!t.removed_at,
            ...(t.user_id === userId && !t.removed_at
              ? (() => {
                  const now = ctx.now();
                  const e = canEditTurn({ sentAt: iso(t.created_at)!, openedAt: t.opened_at ? iso(t.opened_at) : null, edits: t.edits, at: now });
                  const r = canRemoveTurn({ sentAt: iso(t.created_at)!, at: now, reported: reportedHere, finished: x.status === 'completed' });
                  return { opened: !!t.opened_at, sign: turnSign(t, shareRead), editSeconds: e.ok ? Math.max(0, Math.ceil((new Date(t.created_at).getTime() + EDITS.turns.editMinutes * 60_000 - now.getTime()) / 1000)) : 0, editsLeft: Math.max(0, EDITS.turns.maxEdits - t.edits), removable: r.ok };
                })()
              : {}),
            words: t.words,
            card: t.card,
            // The other person's wing on it, seen by the two of them only.
            wing: t.removed_at ? null : wing(t.user_id, t.step),
            at: iso(t.created_at),
            // The other person sees a photo only once YuhShi's scan has shown it; held or refused stays "checking" for them.
            photo: t.photo_id ? { id: t.photo_id, status: t.photo_status === 'shown' ? 'shown' : t.user_id === userId ? (t.photo_status === 'refused' ? 'refused' : 'checking') : 'checking' } : null,
            voice: t.media_id ? { id: t.media_id, loudness: loudnessView(t.voice_loudness), ...(t.voice_kind === 'audio' ? { file: true, seconds: t.voice_seconds != null ? Math.round(t.voice_seconds) : null } : {}) } : null,
            // A video, like a photo, reaches the other person only once YuhShi's scan of its frames has shown it.
            video: t.video_id
              ? { id: t.video_id, status: t.video_status === 'shown' ? 'shown' : t.user_id === userId ? (t.video_status === 'refused' ? 'refused' : 'checking') : 'checking', seconds: t.seconds === null ? null : Math.round(t.seconds), aspect: t.width && t.height ? Math.round((t.width / t.height) * 1000) / 1000 : null, signed: t.signed, loudness: loudnessView(t.video_loudness) }
              : null,
            // Whether the other person may save this turn's photo (the sender decides, L27).
            saveOk: t.save_ok,
          })),
          next,
          videoStep: video,
          // YuhShi's safety team reads a YuhShi between two new people: both are told, here.
          firstMeeting: x.first_meeting === true,
          covered,
          games: blocked ? [] : await swapRoundsFor(ctx.db, x.id, userId),
          keepInTouch: { mine: yes.includes(userId), mutual: yes.length === 2 },
          feedbackGiven: (await ctx.db.query('SELECT 1 FROM exchange_feedback WHERE exchange_id = $1 AND user_id = $2', [x.id, userId])).length > 0,
        });
      }
      return reply.send({ ok: true, exchanges: out, newHere: await newHere(ctx.db, userId) });
    });

    // Opening a YuhShi marks the other person's turns as opened: from then on they stay as sent (owner, 2026-12-09).
    app.post<{ Params: { id: string } }>('/v1/exchanges/:id/opened', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const x = await exchangeFor(ctx.db, req.params.id);
      if (!x || (x.asker_id !== userId && x.partner_id !== userId)) return fail(reply, 'notFound', 'This YuhShi isn’t available.');
      if (closed(x)) return reply.send({ ok: true });
      const now = ctx.now().toISOString();
      await ctx.db.query('UPDATE exchange_turns SET opened_at = $3 WHERE exchange_id = $1 AND user_id <> $2 AND opened_at IS NULL', [x.id, userId, now]);
      await ctx.db.query("UPDATE notifications SET read_at = $3 WHERE user_id = $1 AND kind = 'turn' AND subject = $2 AND read_at IS NULL", [userId, x.id, now]);
      return reply.send({ ok: true });
    });

    // Your own turn: edit its words until the other person opens it, or remove it for everyone within 24 hours.
    app.post<{ Params: { id: string; step: string }; Body: { action?: unknown; words?: unknown } }>('/v1/exchanges/:id/turns/:step', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const x = await exchangeFor(ctx.db, req.params.id);
      if (!x || (x.asker_id !== userId && x.partner_id !== userId)) return fail(reply, 'notFound', 'This YuhShi isn’t available.');
      const t = await turnFor(ctx.db, x.id, userId, req.params.step);
      if (!t || t.removed_at) return fail(reply, 'notFound', 'This turn isn’t available.');
      const now = ctx.now();
      const keep = (tx: Db) => tx.query('INSERT INTO word_versions (id, kind, subject_id, owner_id, words, saved_at) VALUES ($1, $2, $3, $4, $5, $6)', [newId('event', now.getTime()), 'turn', `${x.id}:${req.params.step}`, userId, JSON.stringify({ words: t.words }), now.toISOString()]);
      if (req.body?.action === 'edit') {
        const ok = canEditTurn({ sentAt: iso(t.created_at)!, openedAt: t.opened_at ? iso(t.opened_at) : null, edits: t.edits, at: now });
        if (!ok.ok) {
          const why = { opened: 'They have opened it, so it stays as sent. You can send another turn.', window: `Turns can be edited for ${EDITS.turns.editMinutes} minutes, until the other person opens them.`, limit: `A turn can be edited ${EDITS.turns.maxEdits} times.` }[ok.reason];
          return fail(reply, 'forbidden', why, { field: 'words' });
        }
        const words = typeof req.body.words === 'string' ? req.body.words.trim() : '';
        if (!words) return fail(reply, 'invalid', 'Write something first, or remove the turn.', { field: 'words' });
        if (words.length > exchanges.turns.textMaxChars) return fail(reply, 'invalid', `Keep it under ${exchanges.turns.textMaxChars} characters.`, { field: 'words' });
        await ctx.db.transaction(async (tx) => {
          await keep(tx);
          await tx.query('UPDATE exchange_turns SET words = $4, edits = edits + 1, edited_at = $5 WHERE exchange_id = $1 AND user_id = $2 AND step = $3', [x.id, userId, req.params.step, words, now.toISOString()]);
        });
        return reply.send({ ok: true, editsLeft: ok.left });
      }
      if (req.body?.action === 'remove') {
        const ok = canRemoveTurn({ sentAt: iso(t.created_at)!, at: now, reported: await turnsReported(ctx.db, x.id, userId), finished: x.status === 'completed' });
        if (!ok.ok) {
          const why = { late: `Turns can be removed for ${EDITS.turns.removeForEveryoneHours} hours after sending.`, reported: 'This turn is part of a report, so it stays while the report is looked at.', finished: 'This YuhShi is finished, so its turns stay as they are.' }[ok.reason];
          return fail(reply, 'forbidden', why);
        }
        await ctx.db.transaction(async (tx) => {
          // The words are kept 30 days for safety review only; both people see "Turn removed". The step still counts.
          await keep(tx);
          await tx.query('UPDATE exchange_turns SET words = NULL, card = NULL, photo_id = NULL, media_id = NULL, video_id = NULL, removed_at = $4 WHERE exchange_id = $1 AND user_id = $2 AND step = $3', [x.id, userId, req.params.step, now.toISOString()]);
        });
        return reply.send({ ok: true });
      }
      return fail(reply, 'invalid', 'Choose edit or remove.', { field: 'action' });
    });

    // YuhConnect connections: people with a Mutual Yes, for asking them directly.
    // People they don't want to be reminded of are left out; ?all=1 has them, for recovery and for who may not see something.
    app.get<{ Querystring: { all?: string } }>('/v1/friends', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await ctx.db.query<{ other_id: string }>(
        `SELECT x.other_id FROM keep_in_touch x JOIN keep_in_touch y ON y.user_id = x.other_id AND y.other_id = x.user_id
          WHERE x.user_id = $1 AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = x.other_id) OR (b.blocker_id = x.other_id AND b.blocked_id = $1))`,
        [userId],
      );
      const friends = [];
      const away = req.query.all ? new Set<string>() : await awayFor(ctx.db, userId);
      for (const r of rows) if (!away.has(r.other_id)) friends.push(await person(ctx.db, r.other_id));
      return reply.send({ ok: true, friends });
    });

    // Photos and sound files for a turn: only the two people in an active exchange, never across a block.
    const participant = async (userId: string, id: string, active: boolean) => {
      const x = await exchangeFor(ctx.db, id);
      if (!x || (x.asker_id !== userId && x.partner_id !== userId) || (active && x.status !== 'active')) return null;
      const other = x.asker_id === userId ? x.partner_id : x.asker_id;
      if (other && (await blockedEitherWay(ctx.db, userId, other))) return null;
      return x;
    };
    const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();

    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/exchanges/:id/photos', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const x = await participant(userId, req.params.id, true);
      if (!x) return fail(reply, 'notFound', "This YuhShi isn't available.");
      return uploadPicture(ctx, scanner, reply, userId, 'exchange', req.body?.data, x.id);
    });

    app.get<{ Params: { id: string; photoId: string }; Querystring: { w?: string } }>('/v1/exchanges/:id/photos/:photoId', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const missing = () => fail(reply, 'notFound', 'There is nothing here.');
      const x = await participant(userId, req.params.id, false);
      if (!x) return missing();
      const row = (await ctx.db.query<{ user_id: string; status: string; file_key: string | null; sizes: string | null }>(
        "SELECT user_id, status, file_key, sizes FROM profile_photos WHERE id = $1 AND exchange_id = $2 AND kind = 'exchange'",
        [req.params.photoId, x.id],
      ))[0];
      // The other person sees it only once shown; its owner also while it is checked. Nothing of theirs in a closed Time Capsule.
      if (!row?.file_key || (closed(x) && row.user_id !== userId) || !(row.status === 'shown' || (row.user_id === userId && row.status === 'checking'))) return missing();
      const wanted = Number(req.query.w);
      const file = await ctx.files.get(sizeKey(row.file_key, sizeFor(widths(row), Number.isFinite(wanted) && wanted > 0 ? wanted : undefined)));
      if (!file) return missing();
      return reply.header('content-type', file.contentType).header('cache-control', 'private, no-store').header('x-robots-tag', 'noindex, noimageindex').send(Buffer.from(file.bytes));
    });

    // A turn's sound file (there are no voice notes in YuhShi, owner 2026-12-18).
    app.get<{ Params: { id: string; mediaId: string } }>('/v1/exchanges/:id/audio/:mediaId', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const missing = () => fail(reply, 'notFound', 'There is nothing here.');
      const x = await participant(userId, req.params.id, false);
      if (!x) return missing();
      const m = (await ctx.db.query<{ storage_key: string; owner_id: string }>("SELECT storage_key, owner_id FROM media_items WHERE id = $1 AND exchange_id = $2 AND kind = 'audio' AND deleted_at IS NULL", [req.params.mediaId, x.id]))[0];
      const file = m && !(closed(x) && m.owner_id !== userId) ? await ctx.files.get(m.storage_key) : null;
      if (!file) return missing();
      return reply.header('content-type', file.contentType).header('cache-control', 'private, no-store').send(Buffer.from(file.bytes));
    });

    // Video turns (L27): sent as the file itself, read and cleaned on the server, checked frame by frame before
    // the other person sees it. One upload a person may wait at a time per exchange.
    app.addContentTypeParser(['application/octet-stream', 'video/mp4', 'video/webm'], { parseAs: 'buffer', bodyLimit: VIDEO.maxBytes + 1024 }, (_req, body, done) => done(null, body));
    // A sound file chosen on the phone or computer (owner, 2026-12-11; registers/media.v1.json audioFile): sent as the
    // file itself, made clean and small here, and used in a turn's sound slot.
    app.post<{ Params: { id: string }; Body: Buffer }>('/v1/exchanges/:id/audio', { bodyLimit: media.kinds.audioFile.pickedMaxBytes + 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const x = await participant(userId, req.params.id, true);
      if (!x) return fail(reply, 'notFound', "This YuhShi isn't available.");
      if (await pausedForReview(ctx.db, userId)) return fail(reply, 'forbidden', 'Adding sound is paused while a person reviews your account.');
      const r = await storeAudioFile(ctx, req.body, userId, { exchangeId: x.id, participants: [x.asker_id, x.partner_id].filter((p): p is string => !!p), key: (id) => `media/${x.id}/${id}` });
      if (!r.ok) return fail(reply, 'invalid', r.message, { field: 'data' });
      return reply.status(201).send({ ok: true, id: r.id, seconds: r.seconds });
    });
    app.post<{ Params: { id: string }; Body: Buffer }>('/v1/exchanges/:id/video', { bodyLimit: VIDEO.maxBytes + 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const x = await participant(userId, req.params.id, true);
      if (!x) return fail(reply, 'notFound', "This YuhShi isn't available.");
      if (await pausedForReview(ctx.db, userId)) return fail(reply, 'forbidden', 'Adding pictures and videos is paused while a person reviews your account.');
      if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(reply, 'invalid', 'Record or choose a video first.', { field: 'data' });
      const raw = new Uint8Array(req.body);
      const type = videoType(raw);
      if (!type || !VIDEO.types.includes(type)) return fail(reply, 'invalid', "This video couldn't be read. Record it again in the app, or choose an MP4 or WebM video.", { field: 'data' });
      const seen = await intake(raw, type);
      if (!seen.ok) {
        const words = {
          unreadable: "This video couldn't be read. Record it again in the app, or choose an MP4 or WebM video.",
          'too-long': `This video is too long. Keep it under ${Math.round(VIDEO.maxSeconds / 60)} minutes; you can trim it in the app.`,
          'too-small': `This video is too small. Choose one at least ${VIDEO.minSidePx} pixels on its shorter side.`,
          'too-large': `This video is too large. The app makes it at most ${VIDEO.maxSidePx} pixels; try again from the app.`,
        } as const;
        return fail(reply, 'invalid', words[seen.reason], { field: 'data' });
      }
      const now = ctx.now();
      const id = newId('media', now.getTime());
      // The copyright check (registers/rights.v1.json): a video whose sound matches a registered song is refused here.
      const matched = matchWords(await checkSound(ctx.db, now, id, userId, seen.print), 'video');
      if (matched) return fail(reply, 'invalid', matched, { field: 'data' });
      const key = `media/${x.id}/${id}`;
      // Only the clean copy is kept: nothing from the uploaded file but its picture and sound.
      await ctx.files.put(key, seen.clean, type);
      await ctx.db.query(
        `INSERT INTO media_items (id, exchange_id, owner_id, participants, storage_key, bytes, stored_at, content_type, kind, status, seconds, width, height, loudness)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'video', 'checking', $9, $10, $11, $12)`,
        [id, x.id, userId, [x.asker_id, x.partner_id], key, seen.clean.length, now.toISOString(), type, seen.info.seconds, seen.info.width, seen.info.height, seen.loudness ? JSON.stringify(seen.loudness) : null],
      );
      return reply.status(202).send({ ok: true, id, status: 'checking', seconds: Math.round(seen.info.seconds) });
    });

    app.get<{ Params: { id: string; mediaId: string } }>('/v1/exchanges/:id/video/:mediaId', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const missing = () => fail(reply, 'notFound', 'There is nothing here.');
      const x = await participant(userId, req.params.id, false);
      if (!x) return missing();
      const m = (await ctx.db.query<{ owner_id: string; status: string; storage_key: string }>(
        "SELECT owner_id, status, storage_key FROM media_items WHERE id = $1 AND exchange_id = $2 AND kind = 'video' AND deleted_at IS NULL",
        [req.params.mediaId, x.id],
      ))[0];
      // The other person sees it only once shown; its owner also while it is checked.
      if (!m || (closed(x) && m.owner_id !== userId) || !(m.status === 'shown' || (m.owner_id === userId && m.status === 'checking'))) return missing();
      const file = await ctx.files.get(m.storage_key);
      if (!file) return missing();
      return sendVideo(req, reply, file);
    });

    // Languages a person chooses to show, for Shared language (at most five; shown only inside an exchange).
    app.post<{ Body: { languages?: unknown } }>('/v1/me/languages', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const list = req.body?.languages;
      // Any of the 122 languages of the shared CruxOmni list (owner, 2026-12-10).
      if (!Array.isArray(list) || !list.every((l) => typeof l === 'string' && (languageCodes as readonly string[]).includes(l))) return fail(reply, 'invalid', 'Choose languages from the list.', { field: 'languages' });
      const languages = [...new Set(list as string[])];
      if (languages.length > exchanges.languages.max) return fail(reply, 'invalid', `Choose up to ${exchanges.languages.max} languages.`, { field: 'languages' });
      await ctx.db.query('UPDATE users SET languages = $2 WHERE id = $1', [userId, languages]);
      return reply.send({ ok: true, languages });
    });

    // The country you live in: stamps and matching use it, so it changes at most once every 90 days, with Confirm
    // it's you (owner, 2026-12-09, edits register); support can allow an early change for a real move.
    app.post<{ Body: { country?: unknown } }>('/v1/me/country', async (req, reply) => {
      const session = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!session) return reply;
      const userId = session.userId;
      const code = String(req.body?.country ?? '').toUpperCase();
      if (!isCountryCode(code)) return fail(reply, 'invalid', 'Choose a country from the list.', { field: 'country' });
      const me = (await ctx.db.query<{ country: string | null; country_changed_at: string | Date | null }>('SELECT country, country_changed_at FROM users WHERE id = $1', [userId]))[0];
      if (me?.country === code) return reply.send({ ok: true, country: code });
      const next = me?.country ? nextChange(me.country_changed_at ? new Date(me.country_changed_at).toISOString() : null, EDITS.country.everyDays, ctx.now()) : null;
      if (next) return fail(reply, 'rateLimited', `You can change your country again on ${next.toISOString().slice(0, 10)}. Moved? Ask Help for an earlier change.`, { field: 'country' });
      if (me?.country && !(await requireConfirmed(ctx.db, ctx.now(), session.sessionId, reply))) return reply;
      await ctx.db.query('UPDATE users SET country = $2, country_changed_at = $3 WHERE id = $1', [userId, code, me?.country ? ctx.now().toISOString() : null]);
      return reply.send({ ok: true, country: code });
    });
  };
}
