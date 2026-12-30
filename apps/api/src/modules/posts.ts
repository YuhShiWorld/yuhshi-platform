import { notHidden, partOpen, askToKeepUp, keptForKeepUps, meantForEveryone, modeOf, settleVideos } from '../profile-mode';
import type { FastifyInstance } from 'fastify';
import { dropSourceFor, keepCut } from './drops';
import { DUET_SHOWN, canHaveDuets, duetAudience, duetFor, duetShownTo, duetWaits, firstsOf, keepDuet, type DuetWith } from './duets';
import { repliesFromPost } from './yarn-replies';
import { isId, newId } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { TestImageScanner, type ImageLabel, type ImageScanner } from '@yuhshi/providers';
import { labelsForText } from '@yuhshi/scan';
import { safety } from '@yuhshi/registers';
import { platformById } from '@yuhshi/registers/platforms';
import { canEditWords, changedRecently, editSecondsLeft, edits as EDITS, showsEdited } from '@yuhshi/registers/edits';
import { HASHTAG_LIMIT, hashtagOf, hashtagsIn, risingTopics, topicKey, topicName, topics as TOPICS } from '@yuhshi/registers/topics';
import { codeLength, newCode, shareLink, videoKind } from '@yuhshi/registers/links';
import { randomBytes } from 'node:crypto';
import { bitsFor, captionWords, cleanCaptions, isCommentOrder, lengthProblem, mentionsIn, orderThreads, video, videoFormat, type CaptionProblem, type Captions, type CommentOrder as CommentOrderName, type VideoFormatId } from '@yuhshi/registers/video';
import { improvedFor, mineChoices, translationHidden } from './rating';
import { requireUser } from '../auth';
import { noRoomFor } from '../kept-files';
import { awayFor, notAway } from '../kindly';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { askForSize, dropStream, isStreamFile, masterList, streamKey, type Made } from '../video-stream';
import { bestThumbnailTime, intake, intakeFile, joinClips, longRunMs, pictureTint, stillFrame, stillFrameFile, videoType, type Loudness, type VideoType } from '../video';
import { decode, sizeFor } from '@yuhshi/scan';
import { sizeKey, uploadPicture, widths } from './photos';
import { copyKey, putPath, saveTo, serveStored, sizeOf } from '../large-files';
import { appendFile, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { playbackGainDb } from '@yuhshi/loudness';
import { areConnected, pausedForReview } from './exchanges';
import { decidePhoto } from './photos';
import { notify } from './notifications';
import { award, awardViewMilestones } from './points';
import { linkable } from './links';
import { askedNames, checkMentions, mentionHints } from './mentions';
import { coverOf, coversOf, guidelineFor, markWords, wordsRefused } from '../public-words';
import { undoFor, violate } from '../violations';
import { activeLimit, blockedEitherWay, resolvePerson, takingPart } from './safety';
import type { OpResult } from './sync';
import { meeting } from '@yuhshi/registers/meeting';
import { comfort } from './meeting';
import { scanVideoFile } from './videos';
import { levelsFor, shownLevels } from './engagement';
import { attach, attachable, attachmentsFor, dropCommentMedia, sweepUnsentCommentMedia } from './comment-media';
import { blocking } from '@yuhshi/registers/rights';
import { checkSound, soundSections } from './rights';
import { keepVideoTrack, trackUsable } from './music';

/**
 * YuhGlints and YuhYarns (Master Blueprint L28; Video Framework). Posting, the checks and a person's review,
 * sets that end, Keep up with, private reactions and comments. Every setting is read from registers/video.v1.json.
 *
 * A video is sent as files first (the copies made on the phone), read and cleaned on the server, then posted with
 * a `video.submitted` change. It stays Submitted until each copy's frames have passed YuhShi's own image scan and,
 * for a new account's first 3 videos to Everyone and anything a check holds, a person has looked at it. Titles,
 * descriptions, comments and reactions stay with the video under its rules: the permanent log keeps only that
 * something happened. Keep up with and reactions are logged in the person's own stream, so a creator never reads
 * who keeps up with them or who reacted; creators see totals only from 5.
 */
type Tx = Db;
type Op = { type: string; subject: string; payload: Record<string, unknown>; opId: string };
type Visibility = 'everyone' | 'connected' | 'only-me';
type CommentSetting = 'everyone' | 'connected' | 'off';
type Copy = { key: string; bytes: number; width: number; height: number; type: VideoType };
type Copies = { main: Copy; small?: Copy; still?: { key: string; bytes: number; tint?: string | null }; thumb?: { key: string; bytes: number; at: number } };
/** The thumbnail chosen in YuhStudio (NEW UPDATE, owner 2026-12-18): automatic, a frame of the video, or the creator's own photo. */
type Thumbnail = { kind: 'auto' } | { kind: 'frame'; at: number } | { kind: 'photo'; id: string };
export type Post = {
  id: string;
  thumbnail?: Thumbnail | null;
  pinned_comment_id?: string | null;
  code?: string | null;
  except_ids?: string[];
  topic?: string | null;
  hashtags?: string[];
  /** Where a cut came from (migration 068): the call's kind, its countries and its drop's code. */
  source?: { kind: 'yuhhop' | 'yuhpub' | 'yuhgo' | 'g-yuhgo' | 'yuhduet'; countries: string[]; dropCode: string | null } | null;
  /** Its creator lets people make YuhDuets with it; and, on a YuhDuet, the first video (registers/duets.v1.json). */
  duets?: boolean;
  duet_of?: string | null;
  duet_with?: DuetWith | null;
  owner_id: string;
  format: VideoFormatId;
  status: string;
  visibility: Visibility;
  comments: CommentSetting;
  hold_comments: boolean;
  open_to_requests: boolean;
  title: string | null;
  description: string | null;
  language: string | null;
  country: string | null;
  seconds: number;
  width: number;
  height: number;
  copies: Copies;
  /** Its sizes and sounds in pieces, once made (video-stream.ts). */
  stream?: Made | null;
  rule: string | null;
  reviewed_by: string | null;
  appealed: boolean;
  created_at: string | Date;
  posted_at: string | Date | null;
  removed_at: string | Date | null;
  loudness: Loudness | null;
  // YuhViews: different age-checked people who watched, each once (owner, 2026-12-11).
  viewers?: number;
  music: boolean;
  captions: Captions | null;
  saveable: boolean;
  place?: string | null;
  /** The business that paid for it (YuhCampaign, session M5): shown with the video everywhere. */
  paid_by?: string | null;
  reply_yarn?: boolean;
  reply_to?: string | null;
  /** In sign language, marked by the creator (registers/video.v1.json signLanguage). */
  signed?: boolean;
  /** Among its creator's first videos, recently (registers/video.v1.json newVoice); only in sets. */
  new_voice?: boolean;
  /** A text YuhYarn: the words and the colour card; null for a video (it has no file, so `copies` is empty). */
  card?: TextCard | null;
};
type TextCard = { words: string; card: string };
const TEXT = (video.formats.find((f) => f.id === 'yarns') as unknown as { text: { minChars: number; maxChars: number; maxLines: number; cards: string[]; defaultCard: string; seconds: { min: number; max: number; wordsPerSecond: number } } }).text;
/** How long a text YuhYarn counts as: about 3 words a second, within 5 to 30 seconds (registers/video.v1.json). */
export function textYarnSeconds(words: string): number {
  const n = words.trim().split(/\s+/u).filter(Boolean).length;
  return Math.min(TEXT.seconds.max, Math.max(TEXT.seconds.min, Math.ceil(n / TEXT.seconds.wordsPerSecond)));
}
/** Is this post a text YuhYarn (no file)? */
const isText = (v: Pick<Post, 'card'>) => Boolean(v.card);

export const VIDEO_OPS = new Set(['video.shared_out', 'video.submitted', 'video.visibility_changed', 'video.deleted', 'video.reacted', 'comment.reacted', 'video.commented', 'keep_up.started', 'keep_up.stopped']);

const P = video.posting;
/** Long videos sent in pieces (registers/video.v1.json posting.pieces; YuhSagas up to 2 GB). */
const PIECES = (P as unknown as { pieces: { singleUpToBytes: number; pieceBytes: number; retries: number; keepHours: number } }).pieces;
const DAY = 24 * 3600_000;
/** See fewer from this YuhTopic (HOME, 2026-12-19): a topic hidden as `topic:` and its words without case or spaces. */
const TOPIC_TARGET = /^topic:[\p{L}\p{N}#_-]{1,40}$/u;
const OPEN = P.formatsOpen as readonly string[];
/** New voice: a video among its creator's first few, for a while after posting (registers/video.v1.json newVoice). */
const NEW_VOICE = (video as unknown as { newVoice: { firstVideos: number; days: number } }).newVoice;
const VISIBILITY = video.visibility.options as readonly Visibility[];
const COMMENTS = video.comments.options as readonly CommentSetting[];
const REACTIONS = video.reactions.kinds as readonly string[];
const YARN_HOURS = (video.formats.find((f) => f.id === 'yarns') as unknown as { story: { lifetimeHours: number } }).story.lifetimeHours;
const FROM = video.reactions.creatorTotalsFrom;
const KEEP_UP_FROM = video.keepUp.privateTotalFrom;
const iso = (d: string | Date | null) => (d === null ? null : new Date(d).toISOString());
const refused = (opId: string, code: string, message: string): OpResult => ({ opId, state: 'failed', code, message });
const CAP = video.captions;
const CAPTION_WORDS: Record<CaptionProblem, string> = {
  shape: 'These captions couldn’t be read. Write them again.',
  language: 'Use each caption language once.',
  'too-many': `Use at most ${CAP.tracks} languages and ${CAP.maxCues} lines.`,
  empty: 'Every caption line needs words.',
  'too-long-line': `Keep each caption line under ${CAP.maxCueChars} characters.`,
  timing: `Show each caption line for ${CAP.minCueSeconds} to ${CAP.maxCueSeconds} seconds.`,
  overlap: 'Caption lines can’t overlap.',
  'past-end': 'A caption line runs past the end of the video.',
};
/** Captions checked against the register and the same text check as titles; null when there are none. */
function captionsFrom(input: unknown, seconds: number): { captions: Captions | null } | { problem: string } {
  if (input === undefined || input === null) return { captions: null };
  const r = cleanCaptions(input, seconds);
  if (!r.ok) return { problem: CAPTION_WORDS[r.problem] };
  if (offPlatform(captionWords(r.captions))) return { problem: 'Captions can’t share phone numbers, addresses, other apps or payment details. People meet you on YuhShi.' };
  return { captions: r.captions };
}
export const offPlatform = (text: string) => labelsForText(text).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers');
/** Where people write to people, a web address is allowed and gets a preview; contact, messaging and payment links still are not (owner, 2026-12-18). */
export const offPlatformWords = (text: string) => labelsForText(text, { webLinks: true }).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers');

/** Tells the person replied to and the people mentioned (each once, the person replied to as a reply). */
async function tellAboutComment(db: Db, c: { id: string; videoId: string; userId: string; words: string; replyTo: string | null; now: Date }) {
  const link = { videoId: c.videoId, commentId: c.id };
  if (c.replyTo && c.replyTo !== c.userId) await notify(db, { userId: c.replyTo, kind: 'reply', subject: c.id, actorId: c.userId, link, now: c.now });
  const names = mentionsIn(c.words);
  if (!names.length) return;
  const rows = await db.query<{ owner_id: string }>("SELECT owner_id FROM usernames WHERE status = 'current' AND lower(name) = ANY($1)", [names]);
  for (const r of rows) {
    if (r.owner_id === c.replyTo || r.owner_id === c.userId) continue;
    await notify(db, { userId: r.owner_id, kind: 'mention', subject: c.id, actorId: c.userId, link, now: c.now });
  }
}

/** Except… : user ids the creator leaves out (at most 500, never themselves); null when the list isn't valid. */
function exceptFrom(input: unknown, userId: string): string[] | null {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input) || input.length > 500) return null;
  const ids = [...new Set(input.map(String))];
  return ids.every((id) => isId(id, 'user') && id !== userId) ? ids : null;
}

/**
 * A free random code for a video's address (registers/addresses.v1.json items.code): secure random, checked free
 * and against blocked words; 8 characters until a kind passes 1% of its codes.
 */
export async function freeCode(db: Db): Promise<string> {
  const count = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM video_posts WHERE code IS NOT NULL'))[0]?.n ?? 0;
  for (;;) {
    const code = newCode((n) => new Uint8Array(randomBytes(n)), codeLength(count));
    if (!(await db.query('SELECT 1 FROM video_posts WHERE code = $1', [code])).length) return code;
  }
}

/** Videos posted before addresses existed get their code the first time they are shown. */
export async function withCodes(db: Db, rows: Post[]): Promise<Post[]> {
  for (const r of rows) {
    if (r.code) continue;
    r.code = await freeCode(db);
    await db.query('UPDATE video_posts SET code = $2 WHERE id = $1 AND code IS NULL', [r.id, r.code]);
  }
  // A YuhDuet always says whose video came first.
  for (const [id, first] of await firstsOf(db, rows.flatMap((r) => (r.duet_of ? [r.duet_of] : [])))) for (const r of rows) if (r.duet_of === id) r.duet_with = first;
  return rows;
}

async function blockedBetween(db: Db, a: string, b: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [a, b])).length > 0;
}

/**
 * Tells the people mentioned in a video's words (title, description, a text YuhYarn's card) that they were, once per
 * video, and only those who can watch it (never someone left out with Except…, never across a block).
 */
export async function tellMentioned(db: Db, v: Post, texts: readonly (string | null | undefined)[], now: Date, already: readonly (string | null | undefined)[] = []) {
  const before = new Set(already.flatMap((t) => (t ? mentionsIn(t) : [])));
  const fresh = texts.map((t) => (t ? mentionsIn(t).filter((n) => !before.has(n)).map((n) => `@${n}`).join(' ') : null));
  const { reach } = await checkMentions(db, v.owner_id, fresh);
  for (const id of reach) if (await maySee(db, id, v)) await notify(db, { userId: id, kind: 'mention', subject: v.id, actorId: v.owner_id, link: { videoId: v.id }, now });
}

/** @mentions in a comment: the shared rule (modules/mentions.ts), with the person replied to always allowed. */
async function mentionProblem(db: Db, userId: string, words: string, replyTo: string | null): Promise<string | null> {
  return (await checkMentions(db, userId, [words], replyTo)).problem;
}

export async function postFor(db: Db, id: string): Promise<Post | null> {
  if (!isId(id, 'video')) return null;
  return (await db.query<Post>('SELECT * FROM video_posts WHERE id = $1', [id]))[0] ?? null;
}

/** Whether someone may comment on a video now: always its owner; others under the creator's comment setting. */
export async function commentsOpen(db: Db, userId: string, v: Pick<Post, 'owner_id' | 'comments'>): Promise<boolean> {
  if (v.owner_id === userId) return true;
  return !(v.comments === 'off' || (v.comments === 'connected' && !(await areConnected(db, userId, v.owner_id))));
}

/** Who may watch a video: its owner while it is anywhere but deleted; others only once posted, never across a block. */
/**
 * Keep ups only (owner, 2026-12-08: "Keep ups only (mutual Keep ups)"): people who keep up with each other, and people
 * already connected through a YuhShi or Mutual Yes (who meet in Keep Ups too).
 */
export async function keepUpsOnly(db: Db, viewerId: string, ownerId: string): Promise<boolean> {
  const mutual = await db.query('SELECT 1 FROM keep_up a JOIN keep_up b ON b.user_id = a.creator_id AND b.creator_id = a.user_id WHERE a.user_id = $1 AND a.creator_id = $2', [viewerId, ownerId]);
  return mutual.length > 0 || areConnected(db, viewerId, ownerId);
}

export async function maySee(db: Db, viewerId: string, v: Pick<Post, 'owner_id' | 'status' | 'visibility'> & { id?: string; except_ids?: string[] | null; duet_of?: string | null }): Promise<boolean> {
  if (v.status === 'deleted' || v.status === 'escalated') return false;
  if (viewerId === v.owner_id) return true;
  if (v.status !== 'posted') return false;
  if (await blockedEitherWay(db, viewerId, v.owner_id)) return false;
  // Except… : the people the creator left out never see it, and are never told.
  if ((v.except_ids ?? []).includes(viewerId)) return false;
  // A YuhDuet shows two people: whoever may not see the first video doesn't see it here either.
  if (v.duet_of && !(await duetShownTo(db, viewerId, v.duet_of))) return false;
  if (v.visibility === 'everyone') return true;
  if (v.visibility === 'connected') return (await keepUpsOnly(db, viewerId, v.owner_id)) || (!!v.id && keptForKeepUps(db, viewerId, v.id, v.owner_id));
  return false;
}

/** How many of this person's videos a person has already looked at and let through to Everyone. */
async function reviewedPublic(db: Db, ownerId: string): Promise<number> {
  return (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM video_posts WHERE owner_id = $1 AND reviewed_by IS NOT NULL AND posted_at IS NOT NULL AND visibility = 'everyone'", [ownerId]))[0]?.n ?? 0;
}

async function post(tx: Tx, v: Post, now: Date) {
  await tx.query("UPDATE video_posts SET status = 'posted', posted_at = COALESCE(posted_at, $2) WHERE id = $1", [v.id, now.toISOString()]);
  // The people mentioned in its words are told once, when it is first posted, and only if they can watch it.
  if (!v.posted_at) await tellMentioned(tx as unknown as Db, { ...v, status: 'posted' }, [v.title, v.description, v.card?.words ?? null], now);
  await appendToStream(tx, v.id, { id: newId('event', now.getTime()), type: 'video.posted', occurredAt: now.toISOString(), actor: { kind: 'server', id: 'video' }, subject: v.id, payload: { format: v.format } });
  if (v.format === 'yarns') await award(tx as unknown as Db, v.owner_id, 'post-yarn', v.id, now);
}

async function removeVideo(tx: Tx, v: Post, now: Date, rule: string, reason: string | null) {
  await tx.query("UPDATE video_posts SET status = 'removed', rule = $2, reason = $3, removed_at = $4 WHERE id = $1", [v.id, rule, reason, now.toISOString()]);
  await appendToStream(tx, v.id, { id: newId('event', now.getTime()), type: 'video.removed', occurredAt: now.toISOString(), actor: { kind: 'server', id: 'yuhsafe' }, subject: v.id, payload: { rule } });
}

/** The picture that stands for a video: its creator's own photo once checked (they see it before), else the frame. */
export async function thumbnailFile(ctx: AppContext, v: Post, userId: string | null, width?: number): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  if (v.thumbnail?.kind === 'photo') {
    const row = (await ctx.db.query<{ user_id: string; status: string; file_key: string | null; sizes: string | null }>("SELECT user_id, status, file_key, sizes FROM profile_photos WHERE id = $1 AND kind = 'thumbnail'", [v.thumbnail.id]))[0];
    if (row?.file_key && (row.status === 'shown' || (row.user_id === userId && row.status === 'checking'))) {
      const file = await ctx.files.get(sizeKey(row.file_key, sizeFor(widths(row), width)));
      if (file) return file;
    }
  }
  for (const c of [v.copies.thumb, v.copies.still]) {
    const file = c ? await ctx.files.get(c.key) : null;
    if (file) return { bytes: file.bytes, contentType: 'image/jpeg' };
  }
  return null;
}

/** The thumbnail asked for, checked: a frame inside the video, or the creator's own thumbnail photo not refused. */
async function thumbnailFrom(db: Db, userId: string, raw: unknown, seconds: number): Promise<Thumbnail | null> {
  if (raw === undefined || raw === null || raw === 'auto') return { kind: 'auto' };
  const r = raw as { at?: unknown; photo?: unknown };
  if (typeof r.at === 'number') return Number.isFinite(r.at) && r.at >= 0 && r.at <= seconds ? { kind: 'frame', at: Math.round(r.at * 10) / 10 } : null;
  if (typeof r.photo === 'string' && isId(r.photo, 'photo')) {
    const row = (await db.query<{ status: string }>("SELECT status FROM profile_photos WHERE id = $1 AND user_id = $2 AND kind = 'thumbnail'", [r.photo, userId]))[0];
    return row && ['checking', 'held', 'shown'].includes(row.status) ? { kind: 'photo', id: r.photo } : null;
  }
  return null;
}

/**
 * Makes the frame thumbnail (a chosen moment, or the best frame for the automatic one) from the main copy on disk,
 * scans it with YuhShi's own image scan and keeps it beside the video. Returns the labels found (null: try later).
 */
async function makeThumbnail(ctx: AppContext, scanner: ImageScanner, v: Post, path: string): Promise<ImageLabel[] | null> {
  const t = v.thumbnail ?? { kind: 'auto' };
  if (t.kind === 'photo') return [];
  const c = v.copies.main;
  const info = { width: c.width, height: c.height, seconds: Number(v.seconds) };
  const at = t.kind === 'frame' ? t.at : await bestThumbnailTime(path, c.type, info);
  const jpeg = await stillFrameFile(path, c.type, info, { at, side: 1280 });
  if (!jpeg) return null;
  let found: ImageLabel[];
  try {
    found = await scanner.scan({ original: jpeg, pixels: await decode(jpeg, 'image/jpeg') });
  } catch {
    return null;
  }
  const key = `${c.key}.thumb`;
  await ctx.files.put(key, jpeg, 'image/jpeg');
  const copies: Copies = { ...v.copies, thumb: { key, bytes: jpeg.length, at } };
  v.copies = copies;
  await ctx.db.query('UPDATE video_posts SET copies = $2 WHERE id = $1', [v.id, JSON.stringify(copies)]);
  return found;
}

async function dropFiles(ctx: AppContext, copies: Copies) {
  if (copies.main) await dropStream(ctx, copies.main.key);
  for (const c of [copies.main, copies.small, copies.still, copies.thumb]) if (c) await ctx.files.remove(c.key);
}

/**
 * Applies a video change inside the sync transaction. Returns a refusal, or the payload to keep in the permanent
 * log: never a title, description, comment, reaction's target creator or the person kept up with.
 */
export async function applyVideoOp(ctx: AppContext, tx: Tx, userId: string, op: Op): Promise<{ refused: OpResult } | { payload: Record<string, unknown> }> {
  const { type, subject, payload, opId } = op;
  const now = ctx.now();
  const no = (code: string, message: string) => ({ refused: refused(opId, code, message) });

  if (type === 'video.submitted') {
    if (!isId(subject, 'video')) return no('invalid', 'This video has no valid ID.');
    if (await postFor(tx, subject)) return no('conflict', 'This video is already posted.');
    const format = String(payload.format ?? '');
    if (!OPEN.includes(format)) return no('invalid', 'Choose YuhGlints, YuhYarns, YuhSagas or YuhLessons.');
    const visibility = payload.visibility as Visibility;
    // No default: the person chooses who sees it before posting (Video Framework, visibility).
    if (!VISIBILITY.includes(visibility)) return no('invalid', 'Choose who can see this video.');
    const comments = (payload.comments ?? video.comments.default) as CommentSetting;
    if (!COMMENTS.includes(comments)) return no('invalid', 'Choose who can write YuhComments.');
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    const description = typeof payload.description === 'string' ? payload.description.trim() : '';
    if ([...title].length > P.titleMaxChars) return no('invalid', `Keep the title under ${P.titleMaxChars} characters.`);
    if ([...description].length > P.descriptionMaxChars) return no('invalid', `Keep the description under ${P.descriptionMaxChars} characters.`);
    if (offPlatform(`${title}\n${description}`)) return no('invalid', 'Titles and descriptions can’t share phone numbers, addresses, other apps or payment details. People meet you on YuhShi.');
    // YuhTopic and Hashtags (owner, 2026-12-09): hashtags live in their own field, lower case; the description keeps none.
    if (hashtagsIn(description).tags.length) return no('invalid', 'Hashtags go in the Hashtags field. Move them there.');
    const topic = payload.topic == null || payload.topic === '' ? null : topicName(String(payload.topic));
    if (topic !== null && (!topic || offPlatform(topic))) return no('invalid', 'Choose a YuhTopic from the list, or add your own.');
    const rawTags = Array.isArray(payload.hashtags) ? payload.hashtags : [];
    const hashtags = [...new Set(rawTags.map((t) => hashtagOf(String(t))).filter(Boolean))];
    // At most 5 hashtags, a YuhTopic's tag included (owner, 2026-12-11).
    if (hashtags.length > HASHTAG_LIMIT) return no('invalid', `Use up to ${HASHTAG_LIMIT} hashtags.`);
    if (rawTags.length > 200 || hashtags.join(' ').length > P.descriptionMaxChars || offPlatform(hashtags.join(' '))) return no('invalid', 'These hashtags can’t be used. Keep them short and about the video.');
    const language = typeof payload.language === 'string' && /^[a-z]{2,3}$/.test(payload.language) ? payload.language : null;
    if (await pausedForReview(tx, userId)) return no('forbidden', 'Adding pictures and videos is paused while a person reviews your account.');
    // @mentions in the video's own words follow the YuhComments rule (a keep-up either way, never across a block).
    const named = await checkMentions(tx, userId, [title, description, typeof (payload.card as { words?: unknown } | null)?.words === 'string' ? ((payload.card as { words: string }).words) : null]);
    if (named.problem) return no('forbidden', named.problem);
    // A text YuhYarn (MVP2 decision 5): words on a colour card, no file. Checked like titles, then posted at once (or
    // looked at by a person first, like a new account's first public videos).
    if (payload.card !== undefined && payload.card !== null) {
      if (format !== 'yarns') return no('invalid', 'Words on a colour card are YuhYarns.');
      const c = payload.card as { words?: unknown; card?: unknown };
      const words = typeof c.words === 'string' ? c.words.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : '';
      if ([...words].length < TEXT.minChars) return no('invalid', 'Write something for your YuhYarn.');
      if ([...words].length > TEXT.maxChars) return no('invalid', `Keep it under ${TEXT.maxChars} characters.`);
      if (words.split('\n').length > TEXT.maxLines) return no('invalid', `Use at most ${TEXT.maxLines} lines.`);
      const card = TEXT.cards.includes(String(c.card)) ? String(c.card) : null;
      if (!card) return no('invalid', 'Choose a colour from the list.');
      if (offPlatform(words)) return no('invalid', 'A YuhYarn can’t share phone numbers, addresses, other apps or payment details. People meet you on YuhShi.');
      const country = (await tx.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
      const except = exceptFrom(payload.except, userId);
      if (except === null) return no('invalid', 'Choose people to leave out from the list.');
      const seconds = textYarnSeconds(words);
      await tx.query(
        `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, hold_comments, open_to_requests, title, description, language, country, seconds, width, height, copies, created_at, loudness, music, captions, saveable, topic, hashtags, code, except_ids, card)
         VALUES ($1, $2, 'yarns', 'checking', $3, $4, $5, false, NULL, NULL, $6, $7, $8, 1080, 1920, '{}', $9, NULL, false, NULL, $10, $11, $12, $13, $14, $15)`,
        [subject, userId, visibility, comments, payload.holdComments === true, language, country, seconds, now.toISOString(), payload.saveable === true, topic, hashtags, await freeCode(tx), visibility === 'only-me' ? [] : except, JSON.stringify({ words, card })],
      );
      await yarnExtras(tx, subject, userId, payload, now);
      const v = (await postFor(tx, subject))!;
      if (visibility === 'everyone' && (await reviewedPublic(tx, userId)) < video.publishing.firstPublicReviewedByPerson) await tx.query("UPDATE video_posts SET status = 'review' WHERE id = $1", [subject]);
      else await post(tx, v, now);
      await settleVideos(tx, userId, subject);
      return { payload: { format, visibility, kind: 'text' } };
    }
    type Up = { id: string; format: string; copy: string; storage_key: string; content_type: VideoType; bytes: string | number; seconds: number; width: number; height: number; loudness: Loudness | null };
    const upload = async (id: unknown, copy: 'main' | 'small') =>
      typeof id === 'string'
        ? ((await tx.query<Up>('SELECT * FROM video_uploads WHERE id = $1 AND owner_id = $2 AND copy = $3 AND format = $4 AND used_by IS NULL', [id, userId, copy, format]))[0] ?? null)
        : null;
    const main = await upload(payload.upload, 'main');
    if (!main) return no('invalid', 'This video’s file is missing. Send it again from the app.');
    // A matching section of a registered song still open: fixed in the editor first (registers/rights.v1.json).
    if (blocking(await soundSections(tx, main.id)).length) return no('invalid', 'Parts of this video’s sound match a registered song. Mute, replace or cut them in the editor first.');
    const full = format === 'yarns' ? null : await noRoomFor({ db: tx as unknown as Db, now: ctx.now }, userId, Number(main.bytes));
    if (full) return no('conflict', full);
    const small = payload.small === undefined || payload.small === null ? null : await upload(payload.small, 'small');
    if (payload.small && (!small || Math.abs(small.seconds - main.seconds) > 1)) return no('invalid', 'The smaller copy of this video doesn’t match. Send it again from the app.');
    const length = lengthProblem(format as VideoFormatId, main.seconds);
    if (length) return no('invalid', length.reason === 'too-short' ? `Make it at least ${length.limit} seconds.` : `Keep it under ${length.limit} seconds.`);
    const unkind = await wordsRefused(tx as unknown as Db, userId, `${title}\n${description}`, now);
    if (unkind) return no('forbidden', unkind);
    const cap = captionsFrom(payload.captions, main.seconds);
    if ('problem' in cap) return no('invalid', cap.problem);
    const copy = (u: Up): Copy => ({ key: u.storage_key, bytes: Number(u.bytes), width: u.width, height: u.height, type: u.content_type });
    // The still made when the main copy was sent (if it could be made) goes with the post and is removed with it.
    const still = await ctx.files.get(`${main.storage_key}.still`);
    // Its own colour goes with it, so cards show the picture's colour before the picture loads (HOME).
    const tint = still ? await pictureTint(still.bytes) : null;
    const copies: Copies = { main: copy(main), ...(small ? { small: copy(small) } : {}), ...(still ? { still: { key: `${main.storage_key}.still`, bytes: still.bytes.length, tint } } : {}) };
    // A YuhGlint or YuhYarn cut from a YuhDrop (open build list B8): only by someone shown clearly in it, labelled with
    // where it came from.
    const fromDrop = typeof payload.fromDrop === 'string' ? await dropSourceFor(tx as unknown as Db, payload.fromDrop, userId) : null;
    if (fromDrop && !fromDrop.ok) return no('forbidden', fromDrop.message);
    if (fromDrop && format !== 'glints' && format !== 'yarns') return no('invalid', 'A cut from a YuhDrop is a YuhGlint or a YuhYarn.');
    // A YuhDuet: only where the other creator allows them; it then waits for their yes (registers/duets.v1.json).
    const first = await duetFor(tx as unknown as Db, userId, format, payload);
    if (first && 'problem' in first) return no('forbidden', first.problem);
    const thumbnail = await thumbnailFrom(tx, userId, payload.thumbnail, main.seconds);
    if (!thumbnail) return no('invalid', 'Choose the thumbnail again: automatic, a frame of the video or your own photo.');
    const country = (await tx.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
    const except = exceptFrom(payload.except, userId);
    if (except === null) return no('invalid', 'Choose people to leave out from the list.');
    // A partner's track (registers/music.v1.json): only one YuhShi handed out, kept with the post, which is music.
    const track = payload.musicTrack === undefined ? null : await trackUsable(tx as unknown as Db, payload.musicTrack);
    if (payload.musicTrack !== undefined && (!track || payload.music !== true)) return no('invalid', 'This track isn’t available any more. Choose another in Add sound.');
    await tx.query(
      `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, hold_comments, open_to_requests, title, description, language, country, seconds, width, height, copies, created_at, loudness, music, captions, saveable, topic, hashtags, code, except_ids, thumbnail, signed)
       VALUES ($1, $2, $3, 'checking', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26)`,
      [subject, userId, format, visibility, comments, payload.holdComments === true, payload.openToRequests === true, title || null, description || null, language, country, main.seconds, main.width, main.height, JSON.stringify(copies), now.toISOString(), main.loudness ? JSON.stringify(main.loudness) : null, payload.music === true, cap.captions ? JSON.stringify(cap.captions) : null, payload.saveable === true, topic, hashtags, await freeCode(tx), visibility === 'only-me' ? [] : except, JSON.stringify(thumbnail), payload.signed === true],
    );
    await tx.query('UPDATE video_uploads SET used_by = $1 WHERE id = ANY($2)', [subject, [main.id, ...(small ? [small.id] : [])]]);
    if (fromDrop?.ok) await keepCut(tx as unknown as Db, subject, fromDrop, now);
    await keepDuet(tx as unknown as Db, subject, userId, first, payload, now);
    if (format === 'yarns') await yarnExtras(tx, subject, userId, payload, now);
    if (track) await keepVideoTrack(tx as unknown as Db, subject, track, now);
    await settleVideos(tx, userId, subject);
    return { payload: { format, visibility } };
  }

  // Share Out (L22): the creator's own video, or someone else's that they let people save (owner, 2026-12-03), once
  // it has passed the checks. Only the platform, shape and number of parts are kept; never where it went or who saw it.
  if (type === 'video.shared_out') {
    const v = await postFor(tx, subject);
    if (!v || v.status === 'deleted') return no('notFound', 'This video isn’t available.');
    if (v.owner_id !== userId && !v.saveable) return no('forbidden', 'The creator keeps this video in YuhShi, so it can’t be shared out.');
    if (v.status !== 'posted') return no('forbidden', 'You can share this video once YuhShi’s checks are done.');
    if (await duetWaits(tx as unknown as Db, v)) return no('forbidden', 'You can share this YuhDuet once the other creator says yes.');
    const platform = platformById(String(payload.platform ?? ''));
    if (!platform) return no('invalid', 'Choose where to share it.');
    const parts = Number(payload.parts);
    if (!Number.isInteger(parts) || parts < 1 || parts > 20) return no('invalid', 'This share has no valid number of parts.');
    return { payload: { platform: platform.id, shape: platform.shape, parts } };
  }

  if (type === 'video.visibility_changed' || type === 'video.deleted') {
    const v = await postFor(tx, subject);
    if (!v || v.owner_id !== userId || v.status === 'deleted') return no('notFound', 'This video isn’t available.');
    if (type === 'video.deleted') {
      // Gone for everyone: files, comments, reactions and anyone's history of it; downloads go at their next sync.
      await dropFiles(ctx, v.copies);
      await tx.query("UPDATE video_posts SET status = 'deleted', deleted_at = $2, title = NULL, description = NULL, captions = NULL WHERE id = $1", [v.id, now.toISOString()]);
      await tx.query('DELETE FROM comment_reactions WHERE comment_id IN (SELECT id FROM video_comments WHERE video_id = $1)', [v.id]);
      await dropCommentMedia(ctx, { videoId: v.id }, tx);
      for (const t of ['video_comments', 'video_reactions', 'video_views', 'video_saves']) await tx.query(`DELETE FROM ${t} WHERE video_id = $1`, [v.id]);
      await tx.query('DELETE FROM video_hidden WHERE target = $1', [v.id]);
      return { payload: {} };
    }
    const visibility = payload.visibility as Visibility;
    if (!VISIBILITY.includes(visibility)) return no('invalid', 'Choose who can see this video.');
    if (v.status === 'removed') return no('forbidden', 'This video was removed. Ask for a person to look again first.');
    const waits = await duetAudience(tx as unknown as Db, v, visibility);
    if (waits) return no('forbidden', waits);
    // On a private or hidden profile the choice is kept, and shows as far as the profile allows (profile-mode.ts).
    await tx.query('DELETE FROM mode_videos WHERE video_id = $1', [v.id]);
    await tx.query('UPDATE video_posts SET visibility = $2 WHERE id = $1', [v.id, visibility]);
    if (payload.except !== undefined) {
      const except = exceptFrom(payload.except, userId);
      if (except === null) return no('invalid', 'Choose people to leave out from the list.');
      await tx.query('UPDATE video_posts SET except_ids = $2 WHERE id = $1', [v.id, except]);
    }
    // Opening a video to Everyone counts towards the first 3 a person looks at, as if it were posted that way.
    if (visibility === 'everyone' && v.status === 'posted' && !v.reviewed_by && (await reviewedPublic(tx, userId)) < video.publishing.firstPublicReviewedByPerson) {
      await tx.query("UPDATE video_posts SET status = 'review' WHERE id = $1", [v.id]);
    }
    await settleVideos(tx, userId, v.id);
    return { payload: { visibility } };
  }

  if (type === 'video.reacted') {
    if (subject !== userId) return no('invalid', 'Reactions are kept in your own account.');
    const v = typeof payload.video === 'string' ? await postFor(tx, payload.video) : null;
    if (!v || v.owner_id === userId || !(await maySee(tx, userId, v))) return no('notFound', 'This video isn’t available.');
    const kind = payload.kind === null ? null : String(payload.kind ?? '');
    if (kind !== null && !REACTIONS.includes(kind)) return no('invalid', 'Choose a reaction from the list.');
    if (kind === null) await tx.query('DELETE FROM video_reactions WHERE video_id = $1 AND user_id = $2', [v.id, userId]);
    else await tx.query('INSERT INTO video_reactions (video_id, user_id, kind, at) VALUES ($1, $2, $3, $4) ON CONFLICT (video_id, user_id) DO UPDATE SET kind = $3, at = $4', [v.id, userId, kind, now.toISOString()]);
    return { payload: { video: v.id, kind } };
  }

  // A private reaction on someone else's comment (owner, 2026-12-11; L23): never on your own, never across a block.
  if (type === 'comment.reacted') {
    if (subject !== userId) return no('invalid', 'Reactions are kept in your own account.');
    const id = typeof payload.comment === 'string' && isId(payload.comment, 'comment') ? payload.comment : null;
    const c = id ? (await tx.query<{ id: string; video_id: string; user_id: string; status: string }>('SELECT id, video_id, user_id, status FROM video_comments WHERE id = $1', [id]))[0] : undefined;
    const v = c ? await postFor(tx, c.video_id) : null;
    if (!c || !v || c.status !== 'shown' || c.user_id === userId || !(await maySee(tx, userId, v)) || (await blockedBetween(tx, userId, c.user_id))) return no('notFound', 'This YuhComment isn’t available.');
    const kind = payload.kind === null ? null : String(payload.kind ?? '');
    if (kind !== null && !REACTIONS.includes(kind)) return no('invalid', 'Choose a reaction from the list.');
    if (kind === null) await tx.query('DELETE FROM comment_reactions WHERE comment_id = $1 AND user_id = $2', [c.id, userId]);
    else await tx.query('INSERT INTO comment_reactions (comment_id, user_id, kind, at) VALUES ($1, $2, $3, $4) ON CONFLICT (comment_id, user_id) DO UPDATE SET kind = $3, at = $4', [c.id, userId, kind, now.toISOString()]);
    return { payload: { comment: c.id, kind } };
  }

  if (type === 'video.commented') {
    if (!isId(subject, 'comment')) return no('invalid', 'This YuhComment has no valid ID.');
    if ((await tx.query('SELECT 1 FROM video_comments WHERE id = $1', [subject])).length) return no('conflict', 'This comment is already sent.');
    const v = typeof payload.video === 'string' ? await postFor(tx, payload.video) : null;
    if (!v || !(await maySee(tx, userId, v))) return no('notFound', 'This video isn’t available.');
    // Answers to a YuhYarn are private, in YuhChat (owner, 2026-12-23): an older app can't write a public one either.
    if (v.format === 'yarns') return no('forbidden', 'Replies to YuhYarns are private now. Reply from the YuhYarn itself.');
    const own = v.owner_id === userId;
    if (!(await commentsOpen(tx, userId, v))) return no('forbidden', 'YuhComments are closed on this video.');
    const words = typeof payload.words === 'string' ? payload.words.trim() : '';
    // One photo, sound file, short video or YuhShi sticker; words are then optional (owner, 2026-12-11).
    const attachment = await attachable(tx, userId, v.id, payload.attachment);
    if (attachment && 'problem' in attachment) return no('invalid', attachment.problem);
    if (!words && !attachment) return no('invalid', 'Write a YuhComment first.');
    if ([...words].length > P.commentMaxChars) return no('invalid', `Keep comments under ${P.commentMaxChars} characters.`);
    // Comments never open a private conversation (no unsolicited DMs): no numbers, addresses, other apps or payment details.
    if (offPlatformWords(words)) return no('invalid', 'YuhComments can’t share phone numbers, addresses, other apps or payment details. To talk, start a YuhShi.');
    // Replies (owner, 2026-12-08 and 2026-12-09): one thread under each top comment; a reply always works,
    // "Replying to @name", except across a block. Replies to replies join the same thread.
    let parentId: string | null = null;
    let replyTo: string | null = null;
    if (payload.parent !== undefined && payload.parent !== null) {
      const p = isId(String(payload.parent), 'comment') ? (await tx.query<{ id: string; user_id: string; parent_id: string | null; status: string }>('SELECT id, user_id, parent_id, status FROM video_comments WHERE id = $1 AND video_id = $2', [String(payload.parent), v.id]))[0] : undefined;
      if (!p || (p.status !== 'shown' && p.user_id !== userId)) return no('notFound', 'This YuhComment isn’t available any more.');
      parentId = p.parent_id ?? p.id;
      replyTo = p.user_id;
      if (replyTo !== userId && (await blockedBetween(tx, userId, replyTo))) return no('notFound', 'This YuhComment isn’t available any more.');
    }
    const mention = await mentionProblem(tx, userId, words, replyTo);
    if (mention) return no('forbidden', mention);
    const unkind = await wordsRefused(tx as unknown as Db, userId, words, now);
    if (unkind) return no('forbidden', unkind);
    const status = !own && v.hold_comments ? 'waiting' : 'shown';
    await tx.query('INSERT INTO video_comments (id, video_id, user_id, words, status, at, parent_id, reply_to, attachment_kind, attachment_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [subject, v.id, userId, words, status, now.toISOString(), parentId, replyTo === userId ? null : replyTo, attachment?.kind ?? null, attachment?.id ?? null]);
    if (attachment) await attach(tx, attachment, subject);
    // Kind Words in public (public-words.ts): covered for readers, or held until a person has looked.
    const cover = await markWords(tx as unknown as Db, { kind: 'comment', id: subject, userId, words, now });
    if (cover?.state === 'held') return { payload: { video: v.id } };
    // Notifications (owner, 2026-12-09): the person replied to, people mentioned, and the creator when it waits for approval.
    if (status === 'shown') await tellAboutComment(tx, { id: subject, videoId: v.id, userId, words, replyTo, now });
    else await notify(tx, { userId: v.owner_id, kind: 'comments-waiting', subject: v.id, actorId: null, link: { videoId: v.id }, now });
    return { payload: { video: v.id } };
  }

  // Keep up with: private both ways. Logged only in the person's own stream.
  if (subject !== userId) return no('invalid', 'Keeping up is kept in your own account.');
  const creator = typeof payload.creator === 'string' ? payload.creator : '';
  if (!isId(creator, 'user') || creator === userId) return no('invalid', 'Choose someone to keep up with.');
  if (type === 'keep_up.started') {
    const exists = (await tx.query('SELECT 1 FROM users WHERE id = $1', [creator])).length > 0;
    if (!exists || (await blockedEitherWay(tx, userId, creator))) return no('notFound', 'This person isn’t available.');
    // A hidden profile is not there; a private one is asked first (profile-mode.ts).
    if ((await modeOf(tx, creator, now)).now === 'hidden') return no('notFound', 'This person isn’t available.');
    const asked = await askToKeepUp(tx, userId, creator, now);
    if (asked === 'many') return no('rateLimited', 'You asked a lot of people today. Ask more tomorrow.');
    if (asked === 'new-ask') await notify(tx, { userId: creator, kind: 'keep-ask', subject: userId, actorId: userId, now });
    if (asked !== 'keeps') return { payload: {} };
    await tx.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [userId, creator, now.toISOString()]);
  } else {
    await tx.query('DELETE FROM keep_up WHERE user_id = $1 AND creator_id = $2', [userId, creator]);
    // Taking back an ask. One that was answered with a no stays, so it can't be asked again at once.
    if ((await tx.query('DELETE FROM keep_asks WHERE asker_id = $1 AND person_id = $2 AND no_at IS NULL RETURNING asker_id', [userId, creator])).length) await tx.query("DELETE FROM notifications WHERE user_id = $1 AND kind = 'keep-ask' AND actor_id = $2", [creator, userId]);
  }
  return { payload: {} };
}

let running = false;

/**
 * The video post check: each copy's frames through YuhShi's own image scan, then posted, held for a person, or
 * removed. Also clears files sent but never posted, and removed videos' files once the time to ask for a look again
 * has passed.
 */
/** YuhYarns past their 24 hours are deleted for people who switched the archive off (hourly). */
export async function sweepYarns(ctx: AppContext): Promise<{ removed: number }> {
  const now = ctx.now();
  const rows = await ctx.db.query<{ id: string }>(
    "UPDATE video_posts v SET status = 'deleted', deleted_at = $2, title = NULL, description = NULL, captions = NULL FROM users u WHERE u.id = v.owner_id AND u.yarn_archive = false AND v.format = 'yarns' AND v.status = 'posted' AND v.posted_at <= $1 RETURNING v.id",
    [new Date(now.getTime() - YARN_HOURS * 3_600_000).toISOString(), now.toISOString()],
  );
  return { removed: rows.length };
}

export async function checkVideoPosts(ctx: AppContext): Promise<{ checked: number; waiting: number }> {
  const waiting = async () => (await ctx.db.query<{ n: number }>("SELECT count(*)::int AS n FROM video_posts WHERE status = 'checking'"))[0]?.n ?? 0;
  if (running) return { checked: 0, waiting: await waiting() };
  running = true;
  try {
    const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
    const now = ctx.now();
    const rows = await ctx.db.query<Post>("SELECT * FROM video_posts WHERE status = 'checking' ORDER BY created_at LIMIT 5");
    let checked = 0;
    for (const v of rows) if (await checkPost(ctx, scanner, v)) checked += 1;
    // Comment photos, sound files and videos sent but never used in a comment.
    await sweepUnsentCommentMedia(ctx);
    const stale = await ctx.db.query<{ id: string; storage_key: string }>('SELECT id, storage_key FROM video_uploads WHERE used_by IS NULL AND created_at < $1 LIMIT 200', [new Date(now.getTime() - P.uploadsClearedHours * 3600_000).toISOString()]);
    for (const u of stale) {
      await ctx.files.remove(u.storage_key);
      await ctx.files.remove(`${u.storage_key}.still`);
      await ctx.db.query('DELETE FROM video_uploads WHERE id = $1', [u.id]);
    }
    // Pieces of a long video that was never finished (PIECES.keepHours).
    const pieces = await ctx.db.query<{ owner_id: string; set_id: string; n: number; storage_key: string }>('SELECT owner_id, set_id, n, storage_key FROM video_upload_pieces WHERE created_at < $1 LIMIT 500', [new Date(now.getTime() - PIECES.keepHours * 3600_000).toISOString()]);
    for (const x of pieces) {
      await ctx.files.remove(x.storage_key);
      await ctx.db.query('DELETE FROM video_upload_pieces WHERE owner_id = $1 AND set_id = $2 AND n = $3', [x.owner_id, x.set_id, x.n]);
    }
    const expired = await ctx.db.query<Post>("SELECT * FROM video_posts WHERE status = 'removed' AND removed_at < $1 LIMIT 200", [new Date(now.getTime() - P.removedKeptDaysForALookAgain * DAY).toISOString()]);
    for (const v of expired) {
      await dropFiles(ctx, v.copies);
      await ctx.db.query("UPDATE video_posts SET status = 'deleted', deleted_at = $2, title = NULL, description = NULL, captions = NULL WHERE id = $1", [v.id, now.toISOString()]);
    }
    return { checked, waiting: await waiting() };
  } finally {
    running = false;
  }
}

async function checkPost(ctx: AppContext, scanner: ImageScanner, v: Post): Promise<boolean> {
  const later = async () => {
    await ctx.db.query('UPDATE video_posts SET scan_attempts = scan_attempts + 1 WHERE id = $1', [v.id]);
    return false;
  };
  let labels: ImageLabel[] = [];
  // The most skin any frame shows, for people who leave such videos out (registers/meeting.v1.json comfort.modest).
  let skin: number | null = null;
  // Every copy is checked: a smaller copy is a separate file and could show something else.
  for (const c of [v.copies.main, v.copies.small]) {
    if (!c) continue;
    // Read to disk a step at a time and sampled there, so a long YuhSaga is never held whole in memory.
    const dir = await mkdtemp(join(tmpdir(), 'yuhshi-scan-'));
    let found: ImageLabel[] | null = null;
    try {
      const path = join(dir, 'in');
      if (!(await saveTo(ctx.files, c.key, path))) return later();
      found = await scanVideoFile(scanner, path, c.type, c, longRunMs((await stat(path)).size), (n) => (skin = Math.max(skin ?? 0, n)));
      // The thumbnail frame (YuhStudio) is made and scanned with the main copy, while it is on disk.
      if (found && c === v.copies.main && !v.copies.thumb) {
        const thumb = await makeThumbnail(ctx, scanner, v, path);
        found = thumb ? [...found, ...thumb] : null;
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    if (!found) return later();
    labels = [...new Set([...labels, ...found])];
    const so = decidePhoto(labels).status;
    if (so === 'refused' || so === 'escalated') break;
  }
  if (skin !== null) await ctx.db.query('UPDATE video_posts SET skin = $2 WHERE id = $1', [v.id, skin]);
  const now = ctx.now();
  const by = JSON.stringify({ scanner: scanner.name, versions: scanner.versions, at: now.toISOString() });
  const d = decidePhoto(labels);
  if (d.status === 'escalated') {
    // Kept out of view, as received, under a restricted key only as the law requires; the urgent queue acts at once.
    const evidence = `evidence/${v.owner_id}/${v.id}`;
    const dir = await mkdtemp(join(tmpdir(), 'yuhshi-evidence-'));
    try {
      await copyKey(ctx.files, v.copies.main.key, evidence, join(dir, 'in'), 'application/octet-stream');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    await dropFiles(ctx, v.copies);
    await ctx.db.query("UPDATE video_posts SET status = 'escalated', copies = $2, rule = $3, scanned_by = $4 WHERE id = $1", [v.id, JSON.stringify({ main: { ...v.copies.main, key: evidence } }), d.rule, by]);
    return true;
  }
  await ctx.db.transaction(async (tx) => {
    await tx.query('UPDATE video_posts SET scanned_by = $2 WHERE id = $1', [v.id, by]);
    if (d.status === 'refused') return removeVideo(tx, v, now, d.rule, d.reason);
    if (d.status === 'held') return void (await tx.query("UPDATE video_posts SET status = 'held', rule = $2 WHERE id = $1", [v.id, d.rule]));
    // Words that may hurt in its title or description: a person reads them before anyone else (public-words.ts).
    const words = guidelineFor([v.title, v.description, v.card?.words].filter(Boolean).join('\n'));
    if (words && v.reviewed_by === null) return void (await tx.query("UPDATE video_posts SET status = 'held', rule = $2 WHERE id = $1", [v.id, words]));
    // A person looks at a new account's first public videos before anyone else sees them.
    if ((await meantForEveryone(tx, v)) && (await reviewedPublic(tx, v.owner_id)) < video.publishing.firstPublicReviewedByPerson) {
      return void (await tx.query("UPDATE video_posts SET status = 'review' WHERE id = $1", [v.id]));
    }
    await post(tx, v, now);
  });
  return true;
}

/** The status a creator sees, in the register's words, and where it is (the app says what that means in its language). */
function ownerStatus(v: Post): { status: string; stage: 'checking' | 'person' | 'removed' | 'stays' | null } {
  const status = (P.statuses as Record<string, string>)[v.status] ?? 'submitted';
  const stage =
    v.status === 'checking' || v.status === 'escalated'
      ? 'checking'
      : v.status === 'review' || v.status === 'held'
        ? 'person'
        : v.status === 'removed'
          ? v.appealed
            ? 'stays'
            : 'removed'
          : null;
  return { status, stage };
}

type Person = { userId: string; username: string | null; displayName: string | null; country: string | null; nameScript?: string | null; changedName?: boolean; previousUsername?: string | null; pronunciation?: boolean };
/** People as others see them, with Changed recently (owner, 2026-12-09, edits register) and the name in their own script. */
export async function people(db: Db, ids: string[], now: Date = new Date()): Promise<Map<string, Person>> {
  const rows = ids.length
    ? await db.query<{ id: string; display_name: string | null; country: string | null; name: string | null; display_name_script: string | null; display_name_changed_at: string | Date | null; username_changed_at: string | Date | null; username_before: string | null; pronunciation_key: string | null }>(
        "SELECT u.id, u.display_name, u.country, n.name, u.display_name_script, u.display_name_changed_at, u.username_changed_at, u.username_before, u.pronunciation_key FROM users u LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE u.id = ANY($1)",
        [ids],
      )
    : [];
  return new Map(
    rows.map((r) => [
      r.id,
      {
        userId: r.id,
        username: r.name,
        displayName: r.display_name,
        country: r.country,
        nameScript: r.display_name_script,
        changedName: changedRecently(r.display_name_changed_at ? iso(r.display_name_changed_at) : null, EDITS.names.changedNameRecentlyDays, now),
        previousUsername: r.username_before && changedRecently(r.username_changed_at ? iso(r.username_changed_at) : null, EDITS.names.changedUsernameRecentlyDays, now) ? r.username_before : null,
        pronunciation: Boolean(r.pronunciation_key),
      },
    ]),
  );
}

/** Creators' own translations (owner, 2026-12-09): { videoId: { lang: { title, description, by: 'creator' } } }. */
async function translationsFor(db: Db, ids: string[]): Promise<Map<string, Record<string, { title: string | null; description: string | null; by: 'creator' }>>> {
  const out = new Map<string, Record<string, { title: string | null; description: string | null; by: 'creator' }>>();
  if (!ids.length) return out;
  for (const r of await db.query<{ video_id: string; lang: string; title: string | null; description: string | null }>('SELECT video_id, lang, title, description FROM video_translations WHERE video_id = ANY($1)', [ids])) {
    out.set(r.video_id, { ...(out.get(r.video_id) ?? {}), [r.lang]: { title: r.title, description: r.description, by: 'creator' } });
  }
  return out;
}

/** The YuhYarn player's settings (registers/video.v1.json yarns). */
const YARNS = (video as unknown as { yarns: { place: { maxChars: number }; collections: { max: number; nameMaxChars: number; itemsMax: number } } }).yarns;

/**
 * What only a YuhYarn carries (owner, 2026-12-23): a place the creator chooses to share (plain words, never contact
 * details), whether people may reply with a YuhYarn of their own, and the YuhYarn this one replies to (only where its
 * creator allows it and may be seen by the writer; otherwise the reply is posted as an ordinary YuhYarn).
 */
async function yarnExtras(tx: Db, id: string, userId: string, payload: Record<string, unknown>, now: Date): Promise<void> {
  const raw = typeof payload.place === 'string' ? payload.place.replace(/\s+/g, ' ').trim().slice(0, YARNS.place.maxChars) : '';
  const place = raw && !labelsForText(raw).length ? raw : null;
  let replyTo: string | null = null;
  if (typeof payload.replyTo === 'string' && isId(payload.replyTo, 'video')) {
    const to = await postFor(tx, payload.replyTo);
    if (to && to.format === 'yarns' && to.status === 'posted' && to.reply_yarn === true && to.owner_id !== userId && (await maySee(tx, userId, to))) replyTo = to.id;
  }
  await tx.query('UPDATE video_posts SET place = $2, reply_yarn = $3, reply_to = $4 WHERE id = $1', [id, place, payload.replyYarn === true, replyTo]);
  // Who can reply and the Ask sticker, chosen before posting: kept with the post itself, so they wait offline with it.
  await repliesFromPost(tx, id, userId, payload, now);
}

export function item(v: Post, creator: Person | undefined, mine?: { reaction: string | null; keepingUp: boolean; listed?: boolean }) {
  return {
    id: v.id,
    // Its public address on yuhshi.com (never app.yuhshi.com); hidden from search unless the creator turns it on.
    ...(v.code ? { code: v.code, link: shareLink(videoKind(v.format), { code: v.code, title: v.title }) } : {}),
    // Its address opens for everyone and goes on doing so: a saved copy may carry it as a QR code (create.v1.json endCard.scan).
    ...(v.code && v.status === 'posted' && v.visibility === 'everyone' && v.format !== 'yarns' ? { linkOpen: true } : {}),
    format: v.format,
    seconds: Math.round(v.seconds),
    // YuhBits: the parts of a longer YuhGlint or YuhYarn (owner, 2026-12-08), as times in the one video.
    bits: bitsFor(v.format, v.seconds),
    aspect: Math.round((v.width / v.height) * 1000) / 1000,
    title: v.title,
    description: v.description,
    language: v.language,
    country: v.country,
    creator: creator ?? null,
    // Sizes let the app say how much data a video uses before it plays (Data Saver).
    copies: v.copies.main ? { main: { bytes: v.copies.main.bytes, height: Math.min(v.copies.main.width, v.copies.main.height) }, small: v.copies.small ? { bytes: v.copies.small.bytes, height: Math.min(v.copies.small.width, v.copies.small.height) } : null } : { main: { bytes: 0, height: 0 }, small: null },
    // It can follow the connection, and be listened to alone (megabytes, said before it plays).
    ...(v.stream ? { stream: { listenBytes: v.stream.sounds.find((s) => s.id === 'listen')?.bytes ?? null } } : {}),
    // A text YuhYarn: the words and the colour card, drawn by the app (nothing to download).
    card: v.card ?? null,
    // Data Saver shows this still (a few KB) before the video plays.
    still: v.copies.still ? { bytes: v.copies.still.bytes, tint: v.copies.still.tint ?? null } : null,
    // A thumbnail to show on cards (YuhStudio): the creator's photo once checked, or the frame; else the still.
    thumb: !!v.copies.thumb || v.thumbnail?.kind === 'photo',
    comments: v.comments,
    openToRequests: v.open_to_requests,
    // Even volume: the turn-down every player applies, and the moment-to-moment levels for Even volume (never on music).
    loudness: { integrated: v.loudness?.integrated ?? null, gainDb: playbackGainDb(v.loudness?.integrated ?? null), shortTerm: v.music ? null : (v.loudness?.shortTerm ?? null), stepSeconds: v.loudness?.stepSeconds ?? 0.5, music: v.music },
    // Captions on by default (for people watching where sound is off); the app shows the first track and, for dual captions, the viewer's language.
    captions: v.captions ?? null,
    topic: v.topic ?? null,
    hashtags: v.hashtags ?? [],
    source: v.source ?? null,
    // Open to YuhDuets (registers/duets.v1.json): its creator said so, and only they are in it.
    duets: v.duets === true && canHaveDuets(v),
    duet: v.duet_with ?? null,
    // Save to phone: others may save only when the creator allows it (off by default).
    saveable: v.saveable === true,
    // The YuhYarn player (owner, 2026-12-23): a place only when the creator shares it; replying with a YuhYarn only
    // where they allow it; the YuhYarn this one replies to.
    place: v.place ?? null,
    ...(v.paid_by ? { paidBy: v.paid_by } : {}),
    replyable: v.format === 'yarns' && v.reply_yarn === true,
    replyTo: v.reply_to ?? null,
    // Cards say what helps you watch (the agreed YuhHome design): sign language, and New voice for new creators.
    signed: v.signed === true,
    newVoice: v.new_voice === true,
    postedAt: iso(v.posted_at),
    ...(mine ? { mine } : {}),
  };
}

export function postsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const largest = Math.max(...OPEN.map((f) => videoFormat(f).uploadMaxBytes));
    app.addContentTypeParser(['application/octet-stream', 'video/mp4', 'video/webm'], { parseAs: 'buffer', bodyLimit: largest + 1024 }, (_req, body, done) => done(null, body));

    // The copies made on the phone, sent before posting. Cleaned at once; only the clean copy is kept.
    app.post<{ Querystring: { format?: string; copy?: string }; Body: Buffer }>('/v1/videos/uploads', { bodyLimit: largest + 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const format = String(req.query.format ?? '');
      // A clip of a camera recording (＋ Create, owner 2026-12-09): checked like any upload but may be short; it is
      // joined with the others before posting (/v1/videos/uploads/join).
      const copy = req.query.copy === 'small' ? 'small' : req.query.copy === 'part' ? 'part' : 'main';
      if (!OPEN.includes(format)) return fail(reply, 'invalid', 'Choose YuhGlints, YuhYarns, YuhSagas or YuhLessons.', { field: 'format' });
      const me = (await ctx.db.query<{ age_checked_at: string | null; real_name: string | null; display_name: string | null }>('SELECT age_checked_at, real_name, display_name FROM users WHERE id = $1', [userId]))[0];
      if (!me?.real_name || !me.display_name) return fail(reply, 'forbidden', 'Add your real name and the name people will see before posting videos.');
      if (!me.age_checked_at) return fail(reply, 'forbidden', 'Finish the age check before posting videos. It takes a minute.');
      const limit = await activeLimit(ctx.db, userId, ctx.now(), 'posts');
      if (limit) return fail(reply, 'forbidden', 'You can’t post videos now. Safety in Settings shows why and how to appeal.');
      if (await pausedForReview(ctx.db, userId)) return fail(reply, 'forbidden', 'Adding pictures and videos is paused while a person reviews your account.');
      const f = videoFormat(format);
      if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(reply, 'invalid', 'Record or choose a video first.', { field: 'data' });
      if (req.body.length > f.uploadMaxBytes) return fail(reply, 'invalid', `This video is too large. ${f.name} can be up to ${Math.round(f.uploadMaxBytes / 1048576)} MB; the app makes it smaller.`, { field: 'data' });
      // Your storage (registers/kept-files.v1.json): the best copy counts once; YuhYarns never do.
      const full = format === 'yarns' || copy === 'small' ? null : await noRoomFor(ctx, userId, req.body.length);
      if (full) return fail(reply, 'conflict', full, { field: 'storage' });
      const raw = new Uint8Array(req.body);
      const type = videoType(raw);
      const unreadable = "This video couldn't be read. Record it again in the app, or choose an MP4 or WebM video.";
      if (!type) return fail(reply, 'invalid', unreadable, { field: 'data' });
      const seen = await intake(raw, type, { maxSeconds: f.maxSeconds, minSidePx: copy === 'small' ? 144 : P.minSidePx, maxSidePx: copy === 'small' ? P.smallCopyMaxSidePx : P.maxSidePx });
      if (!seen.ok) {
        const words = {
          unreadable,
          'too-long': `This video is too long for ${f.name}. Keep it under ${f.maxSeconds} seconds; you can trim it in the app.`,
          'too-small': `This video is too small. Choose one at least ${P.minSidePx} pixels on its shorter side.`,
          'too-large': `This video is too large. The app makes it smaller; try again from the app.`,
        } as const;
        return fail(reply, 'invalid', words[seen.reason], { field: 'data' });
      }
      const short = copy === 'part' ? null : lengthProblem(f.id, seen.info.seconds);
      if (short) return fail(reply, 'invalid', `Make it at least ${short.limit} seconds for ${f.name}.`, { field: 'data' });
      const now = ctx.now();
      const id = newId('file', now.getTime());
      const key = `videos/${userId}/${id}`;
      await ctx.files.put(key, seen.clean, type);
      if (copy === 'main') {
        const still = await stillFrame(seen.clean, type, seen.info);
        if (still) await ctx.files.put(`${key}.still`, still, 'image/jpeg');
      }
      await ctx.db.query(
        'INSERT INTO video_uploads (id, owner_id, format, copy, storage_key, content_type, bytes, seconds, width, height, created_at, loudness) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)',
        [id, userId, format, copy, key, type, seen.clean.length, seen.info.seconds, seen.info.width, seen.info.height, now.toISOString(), seen.loudness ? JSON.stringify(seen.loudness) : null],
      );
      // The copyright check (registers/rights.v1.json): the sections matching the registry go back to the app, which
      // offers to mute, replace or cut them. Clips are checked once joined, and the small copy is the same video.
      const sound = copy === 'main' ? await checkSound(ctx.db, now, id, userId, seen.print) : [];
      return reply.status(201).send({ ok: true, id, seconds: Math.round(seen.info.seconds), width: seen.info.width, height: seen.info.height, bytes: seen.clean.length, sound });
    });

    // A long video in pieces (NEW UPDATE, owner 2026-12-18: YuhSagas up to 2 GB). Each piece is sent and kept on its
    // own, so a dropped connection costs one piece, never the whole video; /finish puts them together on disk.
    const mayUpload = async (userId: string): Promise<string | null> => {
      const me = (await ctx.db.query<{ age_checked_at: string | null; real_name: string | null; display_name: string | null }>('SELECT age_checked_at, real_name, display_name FROM users WHERE id = $1', [userId]))[0];
      if (!me?.real_name || !me.display_name) return 'Add your real name and the name people will see before posting videos.';
      if (!me.age_checked_at) return 'Finish the age check before posting videos. It takes a minute.';
      if (await activeLimit(ctx.db, userId, ctx.now(), 'posts')) return 'You can’t post videos now. Safety in Settings shows why and how to appeal.';
      if (await pausedForReview(ctx.db, userId)) return 'Adding pictures and videos is paused while a person reviews your account.';
      return null;
    };
    const SET_ID = /^[a-z0-9-]{8,64}$/;
    app.addContentTypeParser('application/x-yuhshi-piece', { parseAs: 'buffer', bodyLimit: PIECES.pieceBytes + 1024 }, (_req, body, done) => done(null, body));
    app.post<{ Querystring: { format?: string; set?: string; n?: string; total?: string }; Body: Buffer }>('/v1/videos/uploads/pieces', { bodyLimit: PIECES.pieceBytes + 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const format = String(req.query.format ?? '');
      if (!OPEN.includes(format)) return fail(reply, 'invalid', 'Choose YuhGlints, YuhYarns, YuhSagas or YuhLessons.', { field: 'format' });
      const refused = await mayUpload(userId);
      if (refused) return fail(reply, 'forbidden', refused);
      const f = videoFormat(format);
      const set = String(req.query.set ?? '');
      const n = Number(req.query.n);
      const most = Math.ceil(f.uploadMaxBytes / PIECES.pieceBytes);
      if (!SET_ID.test(set)) return fail(reply, 'invalid', 'Send the video again from the app.', { field: 'set' });
      if (!Number.isInteger(n) || n < 0 || n >= most) return fail(reply, 'invalid', `This video is too large. ${f.name} can be up to ${Math.round(f.uploadMaxBytes / 1048576)} MB.`, { field: 'n' });
      if (!Buffer.isBuffer(req.body) || !req.body.length || req.body.length > PIECES.pieceBytes) return fail(reply, 'invalid', 'Send the video again from the app.', { field: 'data' });
      const sent = Number((await ctx.db.query<{ total: string | number }>('SELECT coalesce(sum(bytes), 0) AS total FROM video_upload_pieces WHERE owner_id = $1 AND set_id = $2 AND n <> $3', [userId, set, n]))[0]?.total ?? 0);
      if (sent + req.body.length > f.uploadMaxBytes) return fail(reply, 'invalid', `This video is too large. ${f.name} can be up to ${Math.round(f.uploadMaxBytes / 1048576)} MB.`, { field: 'data' });
      // The app says how big the whole video is, so a full storage is said before the first piece, not after the last.
      const whole = Math.max(sent + req.body.length, Math.min(Number(req.query.total) || 0, f.uploadMaxBytes));
      const full = format === 'yarns' ? null : await noRoomFor(ctx, userId, whole);
      if (full) return fail(reply, 'conflict', full, { field: 'storage' });
      const key = `pieces/${userId}/${set}/${n}`;
      await ctx.files.put(key, new Uint8Array(req.body), 'application/octet-stream');
      await ctx.db.query(
        'INSERT INTO video_upload_pieces (set_id, owner_id, format, n, storage_key, bytes, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (owner_id, set_id, n) DO UPDATE SET format = EXCLUDED.format, storage_key = EXCLUDED.storage_key, bytes = EXCLUDED.bytes, created_at = EXCLUDED.created_at',
        [set, userId, format, n, key, req.body.length, ctx.now().toISOString()],
      );
      return reply.status(201).send({ ok: true, n });
    });

    // Which pieces of a long video have arrived, so the app sends only the rest after a break in the connection.
    app.get<{ Querystring: { set?: string } }>('/v1/videos/uploads/pieces', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const set = String(req.query.set ?? '');
      if (!SET_ID.test(set)) return fail(reply, 'invalid', 'Send the video again from the app.', { field: 'set' });
      const rows = await ctx.db.query<{ n: number }>('SELECT n FROM video_upload_pieces WHERE owner_id = $1 AND set_id = $2 ORDER BY n', [userId, set]);
      return reply.send({ ok: true, have: rows.map((r) => r.n) });
    });

    app.post<{ Body: { format?: string; set?: string; count?: number } }>('/v1/videos/uploads/finish', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const format = String(req.body?.format ?? '');
      if (!OPEN.includes(format)) return fail(reply, 'invalid', 'Choose YuhGlints, YuhYarns, YuhSagas or YuhLessons.', { field: 'format' });
      const refused = await mayUpload(userId);
      if (refused) return fail(reply, 'forbidden', refused);
      const f = videoFormat(format);
      const set = String(req.body?.set ?? '');
      const count = Number(req.body?.count);
      if (!SET_ID.test(set) || !Number.isInteger(count) || count < 1) return fail(reply, 'invalid', 'Send the video again from the app.', { field: 'set' });
      const rows = await ctx.db.query<{ n: number; storage_key: string; bytes: string | number; format: string }>('SELECT n, storage_key, bytes, format FROM video_upload_pieces WHERE owner_id = $1 AND set_id = $2 ORDER BY n', [userId, set]);
      const missing = Array.from({ length: count }, (_, i) => i).filter((i) => !rows.some((r) => r.n === i && r.format === format));
      if (missing.length || rows.length !== count) return fail(reply, 'invalid', 'Some parts of the video did not arrive. Sending them again.', { field: 'pieces' });
      const total = rows.reduce((t, r) => t + Number(r.bytes), 0);
      const unreadable = "This video couldn't be read. Record it again in the app, or choose an MP4 or WebM video.";
      const dir = await mkdtemp(join(tmpdir(), 'yuhshi-pieces-'));
      try {
        const src = join(dir, 'in');
        let type: VideoType | null = null;
        for (const r of rows) {
          const part = await ctx.files.get(r.storage_key);
          if (!part) return fail(reply, 'invalid', 'Some parts of the video did not arrive. Sending them again.', { field: 'pieces' });
          if (r.n === 0) type = videoType(part.bytes);
          if (!type) return fail(reply, 'invalid', unreadable, { field: 'data' });
          await appendFile(src, part.bytes, { mode: 0o600 });
        }
        const seen = await intakeFile(src, type!, { maxSeconds: f.maxSeconds, minSidePx: P.minSidePx, maxSidePx: P.maxSidePx }, dir, longRunMs(total));
        if (!seen.ok) {
          const words = {
            unreadable,
            'too-long': `This video is too long for ${f.name}. Keep it under ${Math.round(f.maxSeconds / 60)} minutes; you can trim it in YuhEdit.`,
            'too-small': `This video is too small. Choose one at least ${P.minSidePx} pixels on its shorter side.`,
            'too-large': 'This video is too large. The app makes it smaller; try again from the app.',
          } as const;
          return fail(reply, 'invalid', words[seen.reason], { field: 'data' });
        }
        const short = lengthProblem(f.id, seen.info.seconds);
        if (short) return fail(reply, 'invalid', `Make it at least ${short.limit} seconds for ${f.name}.`, { field: 'data' });
        const now = ctx.now();
        const id = newId('file', now.getTime());
        const key = `videos/${userId}/${id}`;
        await putPath(ctx.files, key, seen.cleanPath, type!);
        const still = await stillFrameFile(seen.cleanPath, type!, seen.info);
        if (still) await ctx.files.put(`${key}.still`, still, 'image/jpeg');
        const bytes = (await stat(seen.cleanPath)).size;
        await ctx.db.query(
          'INSERT INTO video_uploads (id, owner_id, format, copy, storage_key, content_type, bytes, seconds, width, height, created_at, loudness) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)',
          [id, userId, format, 'main', key, type, bytes, seen.info.seconds, seen.info.width, seen.info.height, now.toISOString(), seen.loudness ? JSON.stringify(seen.loudness) : null],
        );
        for (const r of rows) await ctx.files.remove(r.storage_key);
        await ctx.db.query('DELETE FROM video_upload_pieces WHERE owner_id = $1 AND set_id = $2', [userId, set]);
        const sound = await checkSound(ctx.db, now, id, userId, seen.print);
        return reply.status(201).send({ ok: true, id, seconds: Math.round(seen.info.seconds), width: seen.info.width, height: seen.info.height, bytes, sound });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });

    // The clips of one camera recording, joined in order into the main copy (＋ Create, owner 2026-12-09). Each clip
    // was cleaned when it arrived; the joined video is checked again as a whole (length, size) before it can post.
    app.post<{ Body: { format?: string; uploads?: unknown } }>('/v1/videos/uploads/join', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const format = String(req.body?.format ?? '');
      if (!OPEN.includes(format)) return fail(reply, 'invalid', 'Choose YuhGlints, YuhYarns, YuhSagas or YuhLessons.', { field: 'format' });
      const ids = Array.isArray(req.body?.uploads) ? (req.body!.uploads as unknown[]).map(String) : [];
      if (ids.length < 1 || ids.length > 50 || new Set(ids).size !== ids.length) return fail(reply, 'invalid', 'Send the clips to join, in order.', { field: 'uploads' });
      const rows = await ctx.db.query<{ id: string; storage_key: string; content_type: string }>(
        "SELECT id, storage_key, content_type FROM video_uploads WHERE id = ANY($1) AND owner_id = $2 AND copy = 'part' AND format = $3 AND used_by IS NULL",
        [ids, userId, format],
      );
      if (rows.length !== ids.length) return fail(reply, 'invalid', 'Some clips are missing. Send them again from the app.', { field: 'uploads' });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const parts: { bytes: Uint8Array; type: VideoType }[] = [];
      for (const id of ids) {
        const r = byId.get(id)!;
        const file = await ctx.files.get(r.storage_key);
        if (!file) return fail(reply, 'invalid', 'Some clips are missing. Send them again from the app.', { field: 'uploads' });
        parts.push({ bytes: file.bytes, type: r.content_type as VideoType });
      }
      const f = videoFormat(format);
      const joined = await joinClips(parts);
      const again = "These clips couldn't be joined. Record them again in the app.";
      if (!joined) return fail(reply, 'invalid', again, { field: 'uploads' });
      const seen = await intake(joined.bytes, joined.type, { maxSeconds: f.maxSeconds, minSidePx: P.minSidePx, maxSidePx: P.maxSidePx });
      if (!seen.ok) return fail(reply, 'invalid', seen.reason === 'too-long' ? `Together these clips are too long for ${f.name}. Keep them under ${f.maxSeconds} seconds.` : again, { field: 'uploads' });
      const short = lengthProblem(f.id, seen.info.seconds);
      if (short) return fail(reply, 'invalid', `Make it at least ${short.limit} seconds for ${f.name}.`, { field: 'uploads' });
      const now = ctx.now();
      const id = newId('file', now.getTime());
      const key = `videos/${userId}/${id}`;
      await ctx.files.put(key, seen.clean, joined.type);
      const still = await stillFrame(seen.clean, joined.type, seen.info);
      if (still) await ctx.files.put(`${key}.still`, still, 'image/jpeg');
      await ctx.db.transaction(async (tx) => {
        await tx.query(
          'INSERT INTO video_uploads (id, owner_id, format, copy, storage_key, content_type, bytes, seconds, width, height, created_at, loudness) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)',
          [id, userId, format, 'main', key, joined.type, seen.clean.length, seen.info.seconds, seen.info.width, seen.info.height, now.toISOString(), seen.loudness ? JSON.stringify(seen.loudness) : null],
        );
        await tx.query('UPDATE video_uploads SET used_by = $1 WHERE id = ANY($2)', [id, ids]);
      });
      const sound = await checkSound(ctx.db, now, id, userId, seen.print);
      return reply.status(201).send({ ok: true, id, seconds: Math.round(seen.info.seconds), width: seen.info.width, height: seen.info.height, bytes: seen.clean.length, sound });
    });

    // Watching: the copy the player asks for, in parts. Data Saver asks for the small copy on mobile data.
    app.get<{ Params: { id: string }; Querystring: { copy?: string } }>('/v1/videos/:id/file', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const missing = () => fail(reply, 'notFound', 'There is nothing here.');
      const v = await postFor(ctx.db, req.params.id);
      // A text YuhYarn has no file: the app draws its words and card.
      if (!v || v.status === 'removed' || isText(v) || !(await maySee(ctx.db, userId, v))) return missing();
      const c = req.query.copy === 'small' && v.copies.small ? v.copies.small : v.copies.main;
      // Read from storage only the part the player asks for (long YuhSagas are never loaded whole).
      return (await serveStored(req, reply, ctx.files, c.key, c.type)) ?? missing();
    });

    // The same video in pieces that follow the connection (registers/video.v1.json stream), for the same people. `most`: the
    // size their own choice allows; `want`: one their player would use that may not be made yet.
    app.get<{ Params: { id: string; file: string }; Querystring: { most?: string; want?: string } }>('/v1/videos/:id/stream/:file', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const missing = () => fail(reply, 'notFound', 'There is nothing here.');
      const v = await postFor(ctx.db, req.params.id);
      if (!v?.stream || v.status === 'removed' || !(await maySee(ctx.db, userId, v))) return missing();
      const { file } = req.params;
      if (file === 'video.m3u8') {
        if (req.query.want) await askForSize(ctx.db, v.id, req.query.want);
        return reply.header('content-type', 'application/vnd.apple.mpegurl').header('cache-control', 'private, no-store').header('x-robots-tag', 'noindex').send(masterList(v.stream, Number(req.query.most) || Infinity));
      }
      if (!isStreamFile(file)) return missing();
      return (await serveStored(req, reply, ctx.files, streamKey(v.copies.main.key, file), file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp4', video.stream.keptSeconds)) ?? missing();
    });

    // The still before a Data Saver tap: the same people who may watch, nothing else.
    // Thumbnails (YuhStudio; NEW UPDATE, owner 2026-12-18): the creator's own photo goes through the photo checks
    // like every picture; a frame or the automatic one is made from the video while it is checked.
    const thumbScanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
    app.post<{ Body: { data?: unknown } }>('/v1/videos/thumbnails', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      return uploadPicture(ctx, thumbScanner, reply, userId, 'thumbnail', req.body?.data);
    });

    app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/v1/videos/:id/thumbnail', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || v.status === 'removed' || !(await maySee(ctx.db, userId, v))) return fail(reply, 'notFound', 'There is nothing here.');
      const wanted = Number(req.query.w);
      const file = await thumbnailFile(ctx, v, userId, Number.isFinite(wanted) && wanted > 0 ? wanted : undefined);
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.header('content-type', file.contentType).header('cache-control', 'private, max-age=3600').header('x-content-type-options', 'nosniff').header('x-robots-tag', 'noindex, noimageindex').send(Buffer.from(file.bytes));
    });

    // Changing the thumbnail later, from Your videos: the new frame is made and checked before it shows.
    app.post<{ Params: { id: string }; Body: { thumbnail?: unknown } }>('/v1/me/videos/:id/thumbnail', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || v.owner_id !== userId || v.status === 'deleted' || isText(v)) return fail(reply, 'notFound', 'This video isn’t available.');
      const t = await thumbnailFrom(ctx.db, userId, req.body?.thumbnail, Number(v.seconds));
      if (!t) return fail(reply, 'invalid', 'Choose the thumbnail again: automatic, a frame of the video or your own photo.', { field: 'thumbnail' });
      const old = v.copies.thumb;
      const copies: Copies = { ...v.copies };
      delete copies.thumb;
      v.copies = copies;
      v.thumbnail = t;
      await ctx.db.query('UPDATE video_posts SET thumbnail = $2, copies = $3 WHERE id = $1', [v.id, JSON.stringify(t), JSON.stringify(copies)]);
      if (old) await ctx.files.remove(old.key);
      if (t.kind !== 'photo') {
        const dir = await mkdtemp(join(tmpdir(), 'yuhshi-thumb-'));
        try {
          const path = join(dir, 'in');
          if (!(await saveTo(ctx.files, v.copies.main.key, path))) return fail(reply, 'notFound', 'This video isn’t available.');
          const found = await makeThumbnail(ctx, thumbScanner, v, path);
          if (!found) return fail(reply, 'unavailable', 'The thumbnail couldn’t be made just now. Try again in a minute.');
          const so = decidePhoto(found).status;
          if (so === 'refused' || so === 'escalated' || so === 'held') {
            // A frame that can't be shown is taken away again; the automatic thumbnail stays.
            if (v.copies.thumb) await ctx.files.remove(v.copies.thumb.key);
            const back: Copies = { ...v.copies };
            delete back.thumb;
            await ctx.db.query('UPDATE video_posts SET thumbnail = $2, copies = $3 WHERE id = $1', [v.id, JSON.stringify({ kind: 'auto' }), JSON.stringify(back)]);
            return fail(reply, 'invalid', 'This frame can’t be used as the thumbnail. Choose another moment.', { field: 'thumbnail' });
          }
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      }
      return reply.send({ ok: true, thumbnail: t });
    });

    app.get<{ Params: { id: string } }>('/v1/videos/:id/still', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || v.status === 'removed' || !v.copies.still || !(await maySee(ctx.db, userId, v))) return fail(reply, 'notFound', 'There is nothing here.');
      const file = await ctx.files.get(v.copies.still.key);
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, max-age=86400').header('x-content-type-options', 'nosniff').send(Buffer.from(file.bytes));
    });

    // Save to phone (registers/video.v1.json saveToPhone): the creator's own video, or one its creator lets people
    // save, for the phone to paint with the YuhShi mark. Never for blocked people, removed videos or anyone who may
    // not watch it. Nothing about who saved it is kept.
    app.get<{ Params: { id: string } }>('/v1/videos/:id/save', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || v.status === 'removed' || !(await maySee(ctx.db, userId, v))) return fail(reply, 'notFound', 'There is nothing here.');
      if (v.owner_id !== userId && !v.saveable) return fail(reply, 'forbidden', 'The creator hasn’t let people save this video. You can Download it for later inside YuhShi.');
      // A YuhDuet shows the other creator too: nobody saves it, its maker included, before their yes.
      if (await duetWaits(ctx.db, v)) return fail(reply, 'forbidden', 'You can save this YuhDuet once the other creator says yes.');
      // A text YuhYarn is saved as a picture the phone draws from its words and card, with the still YuhShi mark.
      if (isText(v)) {
        if (v.owner_id !== userId) await ctx.db.query('INSERT INTO video_saves (video_id, user_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [v.id, userId, ctx.now().toISOString()]);
        return reply.send({ ok: true, card: v.card });
      }
      if ((await sizeOf(ctx.files, v.copies.main.key)) === null) return fail(reply, 'notFound', 'There is nothing here.');
      // Counted once per person for the creator's private total; the creator's own saves are not counted.
      if (v.owner_id !== userId) await ctx.db.query('INSERT INTO video_saves (video_id, user_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [v.id, userId, ctx.now().toISOString()]);
      return (await serveStored(req, reply, ctx.files, v.copies.main.key, v.copies.main.type)) ?? fail(reply, 'notFound', 'There is nothing here.');
    });

    // Rising YuhTopics (owner, 2026-12-09): by how many different people chose each one in the window, countries in
    // turn, never a number or a position. Only accounts older than the window count, so new or fake accounts can't
    // push a topic; one person's many videos count once.
    // Drops in the viewer's country (owner, 2026-12-10): Discover opens on Glints until the first drop exists there,
    // then on Drops by itself. YuhDrop (recording a YuhGo, G-YuhGo, YuhHop or YuhPub together) comes with the calls, so
    // until then there are none anywhere; this is where its published drops will be counted.
    app.get<{ Querystring: { country?: string } }>('/v1/drops/available', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      // Live drops with someone from this country in them (YuhDrop, open build list B8).
      const country = typeof req.query.country === 'string' && /^[A-Za-z]{2}$/.test(req.query.country) ? req.query.country.toUpperCase() : null;
      if (!country) return reply.send({ available: false });
      const found = await ctx.db.query("SELECT 1 FROM drops d JOIN drop_people p ON p.drop_id = d.id WHERE d.status = 'live' AND p.answer <> 'removed' AND p.country = $1 LIMIT 1", [country]);
      return reply.send({ available: found.length > 0 });
    });

    app.get('/v1/topics/rising', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const since = new Date(ctx.now().getTime() - TOPICS.rising.windowDays * 86_400_000).toISOString();
      const rows = await ctx.db.query<{ topic: string; person: string; country: string | null }>(
        `SELECT v.topic, v.owner_id AS person, u.country FROM video_posts v JOIN users u ON u.id = v.owner_id
          WHERE v.topic IS NOT NULL AND v.status = 'posted' AND v.created_at >= $1 AND u.created_at < $1
         UNION ALL
         SELECT e.topic, e.asker_id AS person, u.country FROM exchanges e JOIN users u ON u.id = e.asker_id
          WHERE e.topic IS NOT NULL AND e.created_at >= $1 AND u.created_at < $1`,
        [since],
      );
      const names = new Map(rows.map((r) => [topicKey(r.topic), topicName(r.topic)]));
      const rising = risingTopics(rows.map((r) => ({ topic: r.topic, person: r.person, country: r.country ?? '' })));
      return reply.send({ rising: rising.map((k) => names.get(k)!) });
    });

    // Sets that end (Video Framework sections 1, 21, 22): several countries and creators, at least one creator new to
    // the viewer, at most 2 from one creator, nothing seen before, nothing hidden, nobody blocked either way.
    app.get<{ Querystring: { format?: string; kind?: string; country?: string; creator?: string; topics?: string; video?: string; shape?: string; source?: string } }>('/v1/videos/sets', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      // One video, opened from a notification (a mention in its words): only if the viewer may watch it.
      const one = req.query.kind === 'one' ? await postFor(ctx.db, String(req.query.video ?? '')) : null;
      if (req.query.kind === 'one') {
        const yarnGone = one?.format === 'yarns' && one.posted_at && new Date(one.posted_at).getTime() <= ctx.now().getTime() - YARN_HOURS * 3_600_000;
        if (!one || one.status !== 'posted' || one.owner_id === userId || yarnGone || !(await maySee(ctx.db, userId, one))) return fail(reply, 'notFound', 'This video isn’t available.');
      }
      const format = one ? one.format : String(req.query.format ?? 'glints');
      if (!OPEN.includes(format)) return fail(reply, 'invalid', 'Choose YuhGlints, YuhYarns, YuhSagas or YuhLessons.', { field: 'format' });
      const kind = ['fresh', 'country', 'different', 'keep-up', 'from', 'topic', 'spotlight', 'one'].includes(String(req.query.kind)) ? String(req.query.kind) : 'fresh';
      // YuhInterests and YuhMissions (MVP2): videos on any of the YuhTopics asked for, compared in any case and spacing.
      // One person's videos can be narrowed to a YuhTopic too (the creator's search chips, owner 2026-12-17).
      const topics = kind === 'topic' || (kind === 'from' && req.query.topics) ? String(req.query.topics ?? '').split(',').map((t) => t.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 10) : null;
      if (kind === 'topic' && !topics!.length) return fail(reply, 'invalid', 'Choose a YuhTopic.', { field: 'topics' });
      // A topic set can also be narrowed to one place (YuhAtlas › culture and everyday life, MVP2).
      const country = kind === 'country' || (kind === 'topic' && req.query.country) ? String(req.query.country ?? '').toUpperCase() : null;
      if (kind === 'topic' && country !== null && !/^[A-Z]{2}$/.test(country)) return fail(reply, 'invalid', 'Choose a country.', { field: 'country' });
      if (kind === 'country' && !/^[A-Z]{2}$/.test(country!)) return fail(reply, 'invalid', 'Choose a country.', { field: 'country' });
      // One person's videos: from the YuhYarns strip or Keep Ups (only someone you keep up with), or More › More from
      // @username (anyone, within what each video lets you see), in the order they posted.
      const creator = (kind === 'keep-up' || kind === 'from') && req.query.creator !== undefined ? String(req.query.creator) : null;
      if (kind === 'from' && creator === null) return fail(reply, 'invalid', 'Choose whose videos to watch.', { field: 'creator' });
      if (creator !== null && !isId(creator, 'user')) return fail(reply, 'invalid', 'Choose someone you keep up with.', { field: 'creator' });
      // A YuhTopic or any hashtag matches (owner, 2026-12-18: the Similar line "does nothing" on a video with hashtags
      // only): compared without case, spaces or a leading #, as YuhTopic names ($7) and as hashtags ($9).
      const topicKeys = topics ? [...new Set(topics.map((t) => t.replace(/^#+/, '').replace(/\s+/g, '')))].filter(Boolean) : null;
      const tagKeys = topics ? [...new Set(topics.map((t) => hashtagOf(t)))].filter(Boolean) : null;
      // NEW UPDATE (owner, 2026-12-18): Discover's two sections, Glints (upright and square) and Watch (wide), and the
      // kind label's tap (more cut from the same kind of call). Unknown values are ignored, never an error.
      const shape = req.query.shape === 'vertical' || req.query.shape === 'wide' ? String(req.query.shape) : null;
      // 'any' is every video cut from a call that its people chose to share: YuhHome's YuhDrops row (HOME, 2026-12-19).
      const source = ['yuhhop', 'yuhpub', 'yuhgo', 'g-yuhgo', 'yuhduet', 'any'].includes(String(req.query.source)) ? String(req.query.source) : null;
      // A section (Glints or YuhVista) holds YuhGlints and YuhSagas alike, chosen by shape (NEW UPDATE, owner 2026-12-18).
      const formatsIn = format === 'glints' && shape ? ['glints', 'sagas'] : [format];
      const S = video.sets;
      const size = one ? 1 : (S.size as Record<string, number>)[format]!;
      const { modest } = await comfort(ctx.db, userId);
      // seen: false leaves out what the viewer watched; true finds only that (the Similar line's fallback).
      const find = (seen: boolean) => ctx.db.query<Post & { seen_at?: string }>(
        `SELECT v.*${seen ? ', w.at AS seen_at' : ''},
            (v.posted_at > $13 AND (SELECT count(*) FROM video_posts p2 WHERE p2.owner_id = v.owner_id AND p2.status = 'posted' AND p2.posted_at < v.posted_at) < ${NEW_VOICE.firstVideos}) AS new_voice
          FROM video_posts v${seen ? ' JOIN video_views w ON w.video_id = v.id AND w.user_id = $2' : ''}
          WHERE v.status = 'posted' AND v.format = ANY($1::text[]) AND v.owner_id <> $2 AND v.visibility <> 'only-me'
            AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = v.owner_id) OR (b.blocker_id = v.owner_id AND b.blocked_id = $2))
            AND NOT EXISTS (SELECT 1 FROM video_hidden h WHERE h.user_id = $2 AND (h.target = v.id OR h.target = v.owner_id OR h.target = 'topic:' || lower(regexp_replace(coalesce(v.topic, ''), '\\s+', '', 'g'))))
            ${seen ? '' : 'AND NOT EXISTS (SELECT 1 FROM video_views w WHERE w.user_id = $2 AND w.video_id = v.id)'}
            AND ($5::text IS NOT NULL OR ${notAway('$2', 'v.owner_id')})
            AND ($3::text IS NULL OR v.country = $3)
            AND ($4::boolean = false OR EXISTS (SELECT 1 FROM keep_up k WHERE k.user_id = $2 AND k.creator_id = v.owner_id))
            AND ($5::text IS NULL OR v.owner_id = $5)
            AND NOT ($2 = ANY(v.except_ids))
            ${modest ? `AND coalesce(v.skin, 0) < ${meeting.comfort.modest.skinFrom}` : ''}
            AND ${DUET_SHOWN}
            -- A YuhYarn is a story: gone from everyone else 24 hours after posting (owner, 2026-12-08).
            AND (v.format <> 'yarns' OR v.posted_at > $6)
            AND ($7::text[] IS NULL OR lower(regexp_replace(coalesce(v.topic, ''), '\\s+', '', 'g')) = ANY($7) OR v.hashtags && $9::text[])
            -- YuhSpotlight: only videos whose creator said yes, public, until they take them out.
            AND ($8::boolean = false OR (v.visibility = 'everyone' AND EXISTS (SELECT 1 FROM spotlight s WHERE s.video_id = v.id AND s.answer = 'yes' AND s.removed_at IS NULL)))
            AND ($10::text IS NULL OR (v.card IS NULL AND ($10 = 'wide') = (v.width::numeric / NULLIF(v.height, 0) >= $11)) OR (v.card IS NOT NULL AND $10 = 'vertical'))
            AND ($12::text IS NULL OR ($12 = 'any' AND v.source IS NOT NULL AND v.source->>'kind' <> 'yuhduet') OR v.source->>'kind' = $12)
          ORDER BY ${seen ? 'w.at ASC' : 'v.posted_at DESC'} LIMIT 400`,
        [formatsIn, userId, country, kind === 'keep-up', creator, new Date(ctx.now().getTime() - YARN_HOURS * 3_600_000).toISOString(), topicKeys, kind === 'spotlight', tagKeys ?? [], shape, (video as unknown as { sections: { wideFrom: number } }).sections.wideFrom, source, new Date(ctx.now().getTime() - NEW_VOICE.days * 86_400_000).toISOString()],
      );
      const rows = one ? [] : await find(false);
      const connected = new Map<string, boolean>();
      const mayWatch = async (list: Post[]) => {
        const out: Post[] = [];
        for (const v of list) {
          if (v.visibility === 'connected') {
            if (!connected.has(v.owner_id)) connected.set(v.owner_id, await keepUpsOnly(ctx.db, userId, v.owner_id));
            if (!connected.get(v.owner_id) && !(await keptForKeepUps(ctx.db, userId, v.id, v.owner_id))) continue;
          }
          out.push(v);
        }
        return out;
      };
      const visible = await mayWatch(rows);
      const watched = new Set((await ctx.db.query<{ owner_id: string; country: string | null }>('SELECT DISTINCT v.owner_id, v.country FROM video_views w JOIN video_posts v ON v.id = w.video_id WHERE w.user_id = $1', [userId])).flatMap((r) => [r.owner_id, `country:${r.country}`]));
      // Something completely different: countries the viewer hasn't watched come first.
      const pool = kind === 'different' ? [...visible.filter((v) => !watched.has(`country:${v.country}`)), ...visible.filter((v) => watched.has(`country:${v.country}`))] : visible;
      const picked: Post[] = one ? [one] : creator !== null ? visible.slice(0, size).reverse() : [];
      const perCreator = new Map<string, number>();
      const take = (v: Post) => {
        picked.push(v);
        perCreator.set(v.owner_id, (perCreator.get(v.owner_id) ?? 0) + 1);
      };
      const fits = (v: Post) => !picked.includes(v) && (perCreator.get(v.owner_id) ?? 0) < S.maxFromOneCreator;
      // At least one creator the viewer has never watched (not for one person's own videos).
      const fresh = creator === null && !one ? pool.find((v) => !watched.has(v.owner_id)) : undefined;
      if (fresh) take(fresh);
      // Then one country at a time, in turn, so every country is equal and no account takes most of a set.
      const byCountry = new Map<string, Post[]>();
      for (const v of pool) byCountry.set(v.country ?? '', [...(byCountry.get(v.country ?? '') ?? []), v]);
      let added = creator === null && !one;
      while (picked.length < size && added) {
        added = false;
        for (const list of byCountry.values()) {
          if (picked.length >= size) break;
          const next = list.find(fits);
          if (next) {
            take(next);
            added = true;
          }
        }
      }
      // Similar videos: when too few are new, similar videos already watched fill the set, the longest ago first, so the
      // Similar line never comes back empty while similar videos exist (owner, 2026-12-18). Every other rule still holds.
      // The YuhYarns rows keep YuhYarns already watched too, marked seen (a grey ring, the agreed YuhHome design), so a
      // person stays in the row for the day their YuhYarn is up.
      const yarnRow = kind === 'keep-up' && format === 'yarns' && creator === null;
      const alreadySeen = new Set<string>();
      if ((kind === 'topic' || yarnRow) && picked.length < size) {
        for (const v of await mayWatch(await find(true))) {
          if (picked.length >= size) break;
          if (fits(v)) {
            take(v);
            alreadySeen.add(v.id);
          }
        }
      }
      const who = await people(ctx.db, [...new Set(picked.map((v) => v.owner_id))], ctx.now());
      const reactions = new Map((await ctx.db.query<{ video_id: string; kind: string }>('SELECT video_id, kind FROM video_reactions WHERE user_id = $1 AND video_id = ANY($2)', [userId, picked.map((v) => v.id)])).map((r) => [r.video_id, r.kind]));
      const keeping = new Set((await ctx.db.query<{ creator_id: string }>('SELECT creator_id FROM keep_up WHERE user_id = $1', [userId])).map((r) => r.creator_id));
      // Which of these videos are already in one of your lists (YuhSave lights; one tap opens the lists instead).
      const listed = new Set((await ctx.db.query<{ video_id: string }>('SELECT DISTINCT i.video_id FROM saved_list_items i JOIN saved_lists l ON l.id = i.list_id WHERE l.owner_id = $1 AND l.deleted_at IS NULL AND i.video_id = ANY($2)', [userId, picked.map((v) => v.id)])).map((r) => r.video_id));
      const countries = new Set(picked.map((v) => v.country)).size;
      // The public sees words and a mineral, never a number (owner, 2026-12-11: "No public numerical comment counts").
      const levels = await levelsFor(ctx.db, picked.map((v) => v.id));
      // Creators' own translations of the title and description, per language (marked as the creator's).
      const translations = await translationsFor(ctx.db, picked.map((v) => v.id));
      return reply.send({
        ok: true,
        set: {
          format,
          kind,
          size,
          links: await linkable(ctx.db, userId, picked.flatMap((v) => [v.title, v.description, v.card?.words ?? null])),
          items: (await withCodes(ctx.db, picked)).map((v) => ({ ...item(v, who.get(v.owner_id), { reaction: reactions.get(v.id) ?? null, keepingUp: keeping.has(v.owner_id), listed: listed.has(v.id) }), ...(alreadySeen.has(v.id) ? { seen: true } : {}), translations: translations.get(v.id) ?? {}, engagement: shownLevels(levels.get(v.id), v.comments === 'off') })),
          countries,
          // Honest when there isn't a full set: never padded with videos already seen.
          complete: picked.length >= size,
          end: { words: S.endWords, choices: S.atTheEnd },
          autoAdvance: S.autoAdvance,
          startsMuted: S.startsMuted,
          captionsOnByDefault: S.captionsOnByDefault,
        },
      });
    });

    // The YuhYarn player (owner, 2026-12-23): the YuhYarns up now, person by person, by time only: no ranking. From
    // the people you keep up with (never one you paused), or one person's (`user`), a Profile collection's
    // (`collection`, kept past 24 hours by its creator) or the one a link names (`one`). Each says whether you have
    // watched it; nobody else ever learns that, and the creator gets only their own private total.
    app.get<{ Querystring: { user?: string; one?: string; collection?: string } }>('/v1/yarns', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const q = req.query;
      const since = new Date(ctx.now().getTime() - YARN_HOURS * 3_600_000).toISOString();
      let user: string | null = q.user && isId(q.user, 'user') ? q.user : null;
      let collection: string | null = null;
      if (q.collection && isId(q.collection, 'savedList')) {
        const c = (await ctx.db.query<{ id: string; owner_id: string }>('SELECT id, owner_id FROM yarn_collections WHERE id = $1 AND deleted_at IS NULL', [q.collection]))[0];
        if (!c) return fail(reply, 'notFound', 'This collection isn’t available.');
        collection = c.id;
        user = c.owner_id;
      }
      if (q.one && isId(q.one, 'video')) {
        const one = await postFor(ctx.db, q.one);
        if (!one || one.format !== 'yarns' || one.status !== 'posted') return fail(reply, 'notFound', 'This YuhYarn isn’t available.');
        user = one.owner_id;
      }
      const rows = await ctx.db.query<Post & { seen: boolean }>(
        `SELECT v.*, EXISTS (SELECT 1 FROM video_views w WHERE w.user_id = $1 AND w.video_id = v.id) AS seen
           FROM video_posts v
          WHERE v.status = 'posted' AND v.format = 'yarns' AND v.visibility <> 'only-me'
            AND ($4::text IS NOT NULL OR v.posted_at > $2)
            AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM yarn_collection_items ci WHERE ci.collection_id = $4 AND ci.video_id = v.id))
            AND (v.owner_id = $1 AND $3::text = $1 OR v.owner_id <> $1)
            AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = v.owner_id) OR (b.blocker_id = v.owner_id AND b.blocked_id = $1))
            AND NOT ($1 = ANY(v.except_ids))
            AND ($3::text IS NOT NULL AND v.owner_id = $3
                 OR $3::text IS NULL AND EXISTS (SELECT 1 FROM keep_up k WHERE k.user_id = $1 AND k.creator_id = v.owner_id)
                    AND NOT EXISTS (SELECT 1 FROM yarn_pauses p WHERE p.user_id = $1 AND p.creator_id = v.owner_id) AND ${notAway('$1', 'v.owner_id')})
          ORDER BY v.posted_at ASC LIMIT 400`,
        [userId, since, user, collection],
      );
      const may: Array<Post & { seen: boolean }> = [];
      const connected = new Map<string, boolean>();
      for (const v of rows) {
        if (v.owner_id !== userId && v.visibility === 'connected') {
          if (!connected.has(v.owner_id)) connected.set(v.owner_id, await keepUpsOnly(ctx.db, userId, v.owner_id));
          if (!connected.get(v.owner_id) && !(await keptForKeepUps(ctx.db, userId, v.id, v.owner_id))) continue;
        }
        may.push(v);
      }
      const ids = may.map((v) => v.id);
      const who = await people(ctx.db, [...new Set(may.map((v) => v.owner_id))], ctx.now());
      const reactions = new Map((await ctx.db.query<{ video_id: string; kind: string }>('SELECT video_id, kind FROM video_reactions WHERE user_id = $1 AND video_id = ANY($2)', [userId, ids])).map((r) => [r.video_id, r.kind]));
      const keeping = new Set((await ctx.db.query<{ creator_id: string }>('SELECT creator_id FROM keep_up WHERE user_id = $1', [userId])).map((r) => r.creator_id));
      const listed = new Set((await ctx.db.query<{ video_id: string }>('SELECT DISTINCT i.video_id FROM saved_list_items i JOIN saved_lists l ON l.id = i.list_id WHERE l.owner_id = $1 AND l.deleted_at IS NULL AND i.video_id = ANY($2)', [userId, ids])).map((r) => r.video_id));
      const translations = await translationsFor(ctx.db, ids);
      // The creator's own private total (decision A): different people who watched, from 5, never who.
      const mineIds = may.filter((v) => v.owner_id === userId).map((v) => v.id);
      const watched = new Map((mineIds.length ? await ctx.db.query<{ video_id: string; n: number }>('SELECT video_id, count(DISTINCT user_id)::int AS n FROM video_views WHERE video_id = ANY($1) GROUP BY video_id', [mineIds]) : []).map((r) => [r.video_id, r.n]));
      const paused = (await ctx.db.query<{ creator_id: string }>('SELECT creator_id FROM yarn_pauses WHERE user_id = $1', [userId])).map((r) => r.creator_id);
      return reply.send({
        ok: true,
        yarns: (await withCodes(ctx.db, may)).map((v) => ({
          ...item(v, who.get(v.owner_id), { reaction: reactions.get(v.id) ?? null, keepingUp: keeping.has(v.owner_id), listed: listed.has(v.id) }),
          seen: (may.find((m) => m.id === v.id) as { seen: boolean }).seen === true,
          translations: translations.get(v.id) ?? {},
          ...(v.owner_id === userId ? { own: true, watched: (watched.get(v.id) ?? 0) >= video.analytics.totalsFrom ? watched.get(v.id) : null } : {}),
        })),
        links: await linkable(ctx.db, userId, may.flatMap((v) => [v.title, v.description, v.card?.words ?? null])),
        paused,
      });
    });

    // Whose YuhYarns you have paused (Keep up settings shows the switch).
    app.get('/v1/yarns/paused', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      return reply.send({ ok: true, paused: (await ctx.db.query<{ creator_id: string }>('SELECT creator_id FROM yarn_pauses WHERE user_id = $1', [userId])).map((r) => r.creator_id) });
    });
    // Pause one person's YuhYarns (linked to Keep up settings): they leave your YuhYarns rows until you bring them
    // back; the person is never told.
    app.post<{ Body: { creator?: unknown; on?: unknown } }>('/v1/yarns/pause', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const creator = String(req.body?.creator ?? '');
      if (!isId(creator, 'user') || creator === userId) return fail(reply, 'invalid', 'Choose whose YuhYarns to pause.', { field: 'creator' });
      if (req.body?.on === false) await ctx.db.query('DELETE FROM yarn_pauses WHERE user_id = $1 AND creator_id = $2', [userId, creator]);
      else await ctx.db.query('INSERT INTO yarn_pauses (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [userId, creator, ctx.now().toISOString()]);
      return reply.send({ ok: true, paused: req.body?.on !== false });
    });

    // Collections (decision C): YuhYarns their creator pins to their Profile, kept past 24 hours. Others see only
    // collections with something they may watch; never a count.
    app.get<{ Params: { id: string } }>('/v1/users/:id/yarn-collections', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const owner = req.params.id === 'me' ? userId : req.params.id;
      if (!isId(owner, 'user')) return fail(reply, 'notFound', 'This profile isn’t available.');
      if (owner !== userId && (await ctx.db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [userId, owner])).length) return reply.send({ ok: true, collections: [] });
      if (!(await partOpen(ctx.db, userId, owner, 'collections', ctx.now()))) return reply.send({ ok: true, collections: [] });
      const cols = await ctx.db.query<{ id: string; name: string }>('SELECT id, name FROM yarn_collections WHERE owner_id = $1 AND deleted_at IS NULL ORDER BY created_at ASC', [owner]);
      const out = [];
      for (const c of cols) {
        const vids = await ctx.db.query<Post>("SELECT v.* FROM yarn_collection_items ci JOIN video_posts v ON v.id = ci.video_id WHERE ci.collection_id = $1 AND v.status = 'posted' ORDER BY v.posted_at ASC", [c.id]);
        const seeable = [];
        for (const v of vids) if (owner === userId || (await maySee(ctx.db, userId, v))) seeable.push(v);
        if (!seeable.length && owner !== userId) continue;
        const cover = seeable[seeable.length - 1];
        out.push({ id: c.id, name: c.name, cover: cover ? { id: cover.id, card: cover.card ?? null, still: !!cover.copies?.still } : null, ...(owner === userId ? { items: seeable.map((v) => v.id) } : {}) });
      }
      return reply.send({ ok: true, collections: out });
    });
    app.post<{ Body: { name?: unknown } }>('/v1/me/yarn-collections', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const name = String(req.body?.name ?? '').replace(/\s+/g, ' ').trim();
      if (!name || [...name].length > YARNS.collections.nameMaxChars) return fail(reply, 'invalid', `Give the collection a name of up to ${YARNS.collections.nameMaxChars} characters.`, { field: 'name' });
      if (labelsForText(name).length) return fail(reply, 'invalid', 'A collection’s name can’t hold contact or payment details.', { field: 'name' });
      const have = (await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM yarn_collections WHERE owner_id = $1 AND deleted_at IS NULL', [userId]))[0]!.n;
      if (have >= YARNS.collections.max) return fail(reply, 'invalid', `You can have up to ${YARNS.collections.max} collections.`);
      const id = newId('savedList');
      await ctx.db.query('INSERT INTO yarn_collections (id, owner_id, name, created_at) VALUES ($1, $2, $3, $4)', [id, userId, name, ctx.now().toISOString()]);
      return reply.send({ ok: true, collection: { id, name, cover: null, items: [] } });
    });
    app.post<{ Params: { id: string }; Body: { video?: unknown; on?: unknown } }>('/v1/me/yarn-collections/:id/items', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const c = (await ctx.db.query<{ id: string }>('SELECT id FROM yarn_collections WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL', [req.params.id, userId]))[0];
      const v = await postFor(ctx.db, String(req.body?.video ?? ''));
      // Only your own posted YuhYarns, from the day they are up or from your private archive.
      if (!c || !v || v.owner_id !== userId || v.format !== 'yarns' || v.status !== 'posted') return fail(reply, 'notFound', 'Choose one of your own YuhYarns.');
      if (req.body?.on === false) await ctx.db.query('DELETE FROM yarn_collection_items WHERE collection_id = $1 AND video_id = $2', [c.id, v.id]);
      else {
        const n = (await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM yarn_collection_items WHERE collection_id = $1', [c.id]))[0]!.n;
        if (n >= YARNS.collections.itemsMax) return fail(reply, 'invalid', `A collection holds up to ${YARNS.collections.itemsMax} YuhYarns.`);
        await ctx.db.query('INSERT INTO yarn_collection_items (collection_id, video_id, added_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [c.id, v.id, ctx.now().toISOString()]);
      }
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string } }>('/v1/me/yarn-collections/:id/remove', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      await ctx.db.query('UPDATE yarn_collections SET deleted_at = $3 WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL', [req.params.id, userId, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    // Watched: recorded only for making sets, unless the person paused their history.
    app.post<{ Params: { id: string } }>('/v1/videos/:id/seen', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || !(await maySee(ctx.db, userId, v))) return fail(reply, 'notFound', 'This video isn’t available.');
      const paused = (await ctx.db.query<{ video_history_paused: boolean }>('SELECT video_history_paused FROM users WHERE id = $1', [userId]))[0]?.video_history_paused;
      if (!paused && v.owner_id !== userId) {
        const added = await ctx.db.query<{ added: boolean }>('INSERT INTO video_views (user_id, video_id, at) VALUES ($1, $2, $3) ON CONFLICT (user_id, video_id) DO UPDATE SET at = $3 RETURNING (xmax = 0) AS added', [userId, v.id, ctx.now().toISOString()]);
        // YuhViews: a different age-checked person, counted once and kept when they clear their history (owner, 2026-12-11).
        if (added[0]?.added) {
          await ctx.db.query('UPDATE video_posts SET viewers = viewers + 1 WHERE id = $1 AND EXISTS (SELECT 1 FROM users WHERE id = $2 AND age_checked_at IS NOT NULL)', [v.id, userId]);
          await awardViewMilestones(ctx.db, v.id, ctx.now());
        }
      }
      return reply.send({ ok: true, recorded: !paused });
    });

    // Download for later: which downloaded videos this person may still watch. The app removes the rest at once
    // (the creator deleted it, a check or a person removed it, its visibility changed or a block came between them).
    app.post<{ Body: { ids?: unknown } }>('/v1/videos/available', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const ids = Array.isArray(req.body?.ids) ? (req.body.ids as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 500) : null;
      if (!ids) return fail(reply, 'invalid', 'Send the videos to check.', { field: 'ids' });
      const available: string[] = [];
      for (const id of ids) {
        const v = await postFor(ctx.db, id);
        if (v && v.status === 'posted' && (await maySee(ctx.db, userId, v))) available.push(v.id);
      }
      return reply.send({ ok: true, available });
    });

    // Not interested: a video or a creator leaves this person's sets, silently.
    app.post<{ Body: { target?: unknown } }>('/v1/videos/hide', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const target = String(req.body?.target ?? '');
      if (!(isId(target, 'video') || isId(target, 'user') || TOPIC_TARGET.test(target)) || target === userId) return fail(reply, 'invalid', 'Choose a video or a person.', { field: 'target' });
      await ctx.db.query('INSERT INTO video_hidden (user_id, target, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [userId, target, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });
    // Undo, in the same row of More (owner, 2026-12-10): the video or creator comes back to this person's sets.
    app.post<{ Body: { target?: unknown } }>('/v1/videos/unhide', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const target = String(req.body?.target ?? '');
      if (!(isId(target, 'video') || isId(target, 'user') || TOPIC_TARGET.test(target))) return fail(reply, 'invalid', 'Choose a video or a person.', { field: 'target' });
      await ctx.db.query('DELETE FROM video_hidden WHERE user_id = $1 AND target = $2', [userId, target]);
      return reply.send({ ok: true });
    });

    // Viewing history: see, pause and clear (kept 90 days, for sets only).
    app.get('/v1/me/video-history', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const paused = (await ctx.db.query<{ video_history_paused: boolean }>('SELECT video_history_paused FROM users WHERE id = $1', [userId]))[0]?.video_history_paused ?? false;
      const rows = await ctx.db.query<Post & { seen_at: string | Date }>(
        `SELECT v.*, w.at AS seen_at FROM video_views w JOIN video_posts v ON v.id = w.video_id WHERE w.user_id = $1 AND v.status = 'posted' AND ${notAway('$1', 'v.owner_id')} ORDER BY w.at DESC LIMIT 200`,
        [userId],
      );
      const visible = [];
      for (const r of rows) if (await maySee(ctx.db, userId, r)) visible.push(r);
      const who = await people(ctx.db, [...new Set(visible.map((v) => v.owner_id))], ctx.now());
      return reply.send({ ok: true, paused, days: video.history.days, items: visible.map((v) => ({ ...item(v, who.get(v.owner_id)), seenAt: iso(v.seen_at) })) });
    });
    app.post<{ Body: { paused?: unknown } }>('/v1/me/video-history', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (typeof req.body?.paused !== 'boolean') return fail(reply, 'invalid', 'Choose on or off.', { field: 'paused' });
      await ctx.db.query('UPDATE users SET video_history_paused = $2 WHERE id = $1', [userId, req.body.paused]);
      return reply.send({ ok: true, paused: req.body.paused });
    });
    app.delete('/v1/me/video-history', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      await ctx.db.query('DELETE FROM video_views WHERE user_id = $1', [userId]);
      return reply.send({ ok: true });
    });

    // A person's videos on their profile, as the viewer may see them.
    app.get<{ Params: { userId: string }; Querystring: { format?: string } }>('/v1/people/:userId/videos', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const owner = req.params.userId;
      if (!isId(owner, 'user') || (owner !== userId && (await blockedEitherWay(ctx.db, userId, owner)))) return fail(reply, 'notFound', 'There is nothing here.');
      const format = OPEN.includes(String(req.query.format)) ? String(req.query.format) : null;
      const rows = await ctx.db.query<Post>("SELECT * FROM video_posts WHERE owner_id = $1 AND status = 'posted' AND ($2::text IS NULL OR format = $2) ORDER BY posted_at DESC LIMIT 100", [owner, format]);
      const visible = [];
      for (const r of rows) if (await maySee(ctx.db, userId, r)) visible.push(r);
      const who = await people(ctx.db, [owner], ctx.now());
      const keepingUp = (await ctx.db.query('SELECT 1 FROM keep_up WHERE user_id = $1 AND creator_id = $2', [userId, owner])).length > 0;
      const levels = await levelsFor(ctx.db, visible.map((v) => v.id));
      return reply.send({ ok: true, creator: who.get(owner) ?? null, keepingUp, items: (await withCodes(ctx.db, visible)).map((v) => ({ ...item(v, who.get(owner)), engagement: shownLevels(levels.get(v.id), v.comments === 'off') })) });
    });

    // The creator's own videos with their status, comments waiting and private totals (from 5, never who).
    // The private YuhYarn archive in Profile (owner, 2026-12-08): your own stories after their 24 hours, for you alone,
    // deletable one by one, and switched off by you (then each story is deleted when its 24 hours end).
    app.get('/v1/me/yarns/archive', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const on = (await ctx.db.query<{ yarn_archive: boolean }>('SELECT yarn_archive FROM users WHERE id = $1', [userId]))[0]?.yarn_archive ?? true;
      const rows = on
        ? await ctx.db.query<Post>("SELECT * FROM video_posts WHERE owner_id = $1 AND format = 'yarns' AND status = 'posted' AND posted_at <= $2 ORDER BY posted_at DESC LIMIT 200", [userId, new Date(ctx.now().getTime() - YARN_HOURS * 3_600_000).toISOString()])
        : [];
      const me = await people(ctx.db, [userId], ctx.now());
      return reply.send({ ok: true, on, items: (await withCodes(ctx.db, rows)).map((v) => ({ ...item(v, me.get(userId)), postedAt: v.posted_at ? new Date(v.posted_at).toISOString() : null })) });
    });
    app.put<{ Body: { on?: unknown } }>('/v1/me/yarns/archive', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (typeof req.body?.on !== 'boolean') return fail(reply, 'invalid', 'Choose on or off.', { field: 'on' });
      await ctx.db.query('UPDATE users SET yarn_archive = $2 WHERE id = $1', [userId, req.body.on]);
      return reply.send({ ok: true, on: req.body.on });
    });

    app.get('/v1/me/videos', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await ctx.db.query<Post>("SELECT * FROM video_posts WHERE owner_id = $1 AND status <> 'deleted' ORDER BY created_at DESC LIMIT 200", [userId]);
      const ids = rows.map((r) => r.id);
      const reacts = await ctx.db.query<{ video_id: string; kind: string; n: number }>('SELECT video_id, kind, count(*)::int AS n FROM video_reactions WHERE video_id = ANY($1) GROUP BY video_id, kind', [ids]);
      const waiting = new Map((await ctx.db.query<{ video_id: string; n: number }>("SELECT video_id, count(*)::int AS n FROM video_comments WHERE video_id = ANY($1) AND status = 'waiting' GROUP BY video_id", [ids])).map((r) => [r.video_id, r.n]));
      const me = await people(ctx.db, [userId], ctx.now());
      const translations = await translationsFor(ctx.db, ids);
      // Creator-only totals under the viewer's icons (owner, 2026-12-08): each from 5, never who, never shown to others.
      const countBy = async (sql: string) => new Map((await ctx.db.query<{ video_id: string; n: number }>(sql, [ids])).map((r) => [r.video_id, r.n]));
      const shown = await countBy("SELECT video_id, count(*)::int AS n FROM video_comments WHERE video_id = ANY($1) AND status = 'shown' GROUP BY video_id");
      const shares = await countBy("SELECT subject AS video_id, count(*)::int AS n FROM events WHERE type = 'video.shared_out' AND subject = ANY($1) GROUP BY subject");
      const saves = await countBy('SELECT video_id, count(*)::int AS n FROM video_saves WHERE video_id = ANY($1) GROUP BY video_id');
      // YuhViews (owner, 2026-12-11): different age-checked people who watched, each once, kept when they clear their
      // history; the creator's own plays never count.
      const views = new Map(rows.map((r) => [r.id, r.viewers ?? 0]));
      // How many different people take part in the YuhComments, for the creator alone.
      const talkers = await countBy("SELECT video_id, count(DISTINCT user_id)::int AS n FROM video_comments WHERE video_id = ANY($1) AND status = 'shown' GROUP BY video_id");
      const levels = await levelsFor(ctx.db, ids);
      // YuhSpotlight (MVP2): asked and waiting for the creator's answer, or in it now.
      const spot = new Map((await ctx.db.query<{ video_id: string; answer: string | null; removed_at: string | null }>('SELECT video_id, answer, removed_at FROM spotlight WHERE video_id = ANY($1)', [ids])).map((r) => [r.video_id, r.removed_at ? 'out' : (r.answer ?? 'asked')]));
      const from = (n: number | undefined) => (n !== undefined && n >= FROM ? n : null);
      const chosen = new Map((await ctx.db.query<{ video_id: string; was: string }>('SELECT video_id, was FROM mode_videos WHERE video_id = ANY($1)', [rows.map((v) => v.id)])).map((r) => [r.video_id, r.was]));
      return reply.send({
        ok: true,
        items: (await withCodes(ctx.db, rows)).map((v) => {
          const mine = reacts.filter((r) => r.video_id === v.id);
          const total = mine.reduce((n, r) => n + r.n, 0);
          return {
            ...item(v, me.get(userId)),
            translations: translations.get(v.id) ?? {},
            visibility: v.visibility,
            // What they chose, while a private or hidden profile holds it back.
            ...(chosen.has(v.id) ? { chosen: chosen.get(v.id) } : {}),
            holdComments: v.hold_comments,
            ...ownerStatus(v),
            mayAskAgain: v.status === 'removed' && !v.appealed,
            // The Community Guideline a removed video breaks, never what a held one was held for.
            rule: v.status === 'removed' ? v.rule : null,
            commentsWaiting: waiting.get(v.id) ?? 0,
            spotlight: spot.get(v.id) ?? null,
            // Private totals only from 5, so nobody can be picked out; never who reacted.
            reactions: total >= FROM ? { total, kinds: Object.fromEntries(mine.filter((r) => r.n >= FROM).map((r) => [r.kind, r.n])) } : null,
            totals: { reactions: from(total), comments: from(shown.get(v.id)), commentPeople: from(talkers.get(v.id)), shares: from(shares.get(v.id)), saves: from(saves.get(v.id)), views: from(views.get(v.id)) },
            // The same words and mineral everyone else sees, beside the creator's own numbers.
            engagement: shownLevels(levels.get(v.id), v.comments === 'off'),
          };
        }),
      });
    });

    // The creator's comment and request settings for a video (who may see it is a logged change: video.visibility_changed).
    app.post<{ Params: { id: string }; Body: { comments?: unknown; holdComments?: unknown; openToRequests?: unknown; saveable?: unknown; signed?: unknown } }>('/v1/me/videos/:id/settings', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || v.owner_id !== userId || v.status === 'deleted') return fail(reply, 'notFound', 'This video isn’t available.');
      const b = req.body ?? {};
      if (b.comments !== undefined && !COMMENTS.includes(b.comments as CommentSetting)) return fail(reply, 'invalid', 'Choose who can write YuhComments.', { field: 'comments' });
      for (const k of ['holdComments', 'openToRequests', 'saveable', 'signed'] as const) if (b[k] !== undefined && typeof b[k] !== 'boolean') return fail(reply, 'invalid', 'Choose on or off.', { field: k });
      await ctx.db.query('UPDATE video_posts SET comments = COALESCE($2, comments), hold_comments = COALESCE($3, hold_comments), open_to_requests = COALESCE($4, open_to_requests), saveable = COALESCE($5, saveable), signed = COALESCE($6, signed) WHERE id = $1', [v.id, b.comments ?? null, b.holdComments ?? null, b.openToRequests ?? null, b.saveable ?? null, b.signed ?? null]);
      return reply.send({ ok: true });
    });

    // The creator writes or changes captions after posting (null removes them). Same checks as at posting.
    app.post<{ Params: { id: string }; Body: { captions?: unknown } }>('/v1/me/videos/:id/captions', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || v.owner_id !== userId || v.status === 'deleted') return fail(reply, 'notFound', 'This video isn’t available.');
      if (v.status === 'removed') return fail(reply, 'forbidden', 'This video was removed. Ask for a person to look again first.');
      const cap = captionsFrom(req.body?.captions ?? null, v.seconds);
      if ('problem' in cap) return fail(reply, 'invalid', cap.problem, { field: 'captions' });
      await ctx.db.query('UPDATE video_posts SET captions = $2 WHERE id = $1', [v.id, cap.captions ? JSON.stringify(cap.captions) : null]);
      return reply.send({ ok: true, captions: cap.captions });
    });

    // Ask once for a person to look again at a removed video (kept out of view for 30 days for this).
    app.post<{ Params: { id: string } }>('/v1/me/videos/:id/look-again', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || v.owner_id !== userId || v.status !== 'removed') return fail(reply, 'notFound', 'This video isn’t available.');
      if (v.appealed) return fail(reply, 'conflict', 'A person already looked again at this video.');
      await ctx.db.query("UPDATE video_posts SET status = 'review', appealed = true WHERE id = $1", [v.id]);
      return reply.send({ ok: true, status: 'submitted' });
    });

    // Report from a video (owner, 2026-12-11): whether a typed @username takes part in it, so Report can say so at
    // once. The same check runs again when the report arrives (safety.ts takingPart). Unknown names get the same
    // answer as people not taking part, so this never tells whether a username exists.
    app.get<{ Params: { id: string }; Querystring: { username?: string } }>('/v1/videos/:id/taking-part', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || !(await maySee(ctx.db, userId, v))) return fail(reply, 'notFound', 'This video isn’t available.');
      const target = await resolvePerson(ctx.db, { username: String(req.query.username ?? '') });
      const part = target && target !== userId ? await takingPart(ctx.db, userId, { kind: 'post', id: v.id }, target) : null;
      return reply.send({ ok: true, taking: Boolean(part?.taking) });
    });

    // Comments: shown ones for anyone who may watch; waiting ones for the creator and the person who wrote them.
    // Newest first (owner, 2026-12-11: "Comments show the most recent at the top"); the app reads replies in the order
    // they were written under their top comment.
    // The order button (owner, 2026-12-17): newest (default), the creator's first, or replies to you; the pinned one leads.
    app.get<{ Params: { id: string }; Querystring: { order?: string; lang?: string } }>('/v1/videos/:id/comments', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || !(await maySee(ctx.db, userId, v))) return fail(reply, 'notFound', 'This video isn’t available.');
      const owner = v.owner_id === userId;
      const order = isCommentOrder(req.query.order) ? req.query.order : (video.comments.order.default as CommentOrderName);
      const readerLang = typeof req.query.lang === 'string' && /^[a-z]{2,3}$/.test(req.query.lang) ? req.query.lang : null;
      const fetched = await ctx.db.query<{ id: string; user_id: string; words: string; status: string; at: string | Date; edits: number; edited_at: string | Date | null; first_seen_at: string | Date | null; parent_id: string | null; reply_to: string | null; attachment_kind: string | null; attachment_id: string | null; lang: string | null }>(
        `SELECT c.* FROM video_comments c WHERE c.video_id = $1 AND (c.status IN ('shown', 'removed') OR $3 OR c.user_id = $2)
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = c.user_id) OR (b.blocker_id = c.user_id AND b.blocked_id = $2))
         ORDER BY c.at DESC LIMIT 500`,
        [v.id, userId, owner],
      );
      // The pinned comment counts only while it is shown and its writer and the creator are not blocked either way.
      const pinnedRow = v.pinned_comment_id ? fetched.find((c) => c.id === v.pinned_comment_id && c.status === 'shown' && !c.parent_id) : undefined;
      const pinnedId = pinnedRow && !(await blockedEitherWay(ctx.db, v.owner_id, pinnedRow.user_id)) ? pinnedRow.id : null;
      // The language of each comment (B23), found once and kept, so "See in English" shows only where it helps.
      const T = ctx.providers.translate;
      if (T && readerLang) {
        for (const c of fetched.filter((r) => r.lang === null && r.words && r.status === 'shown').slice(0, 50)) {
          c.lang = (await T.detect(c.words).catch(() => null)) ?? 'und';
          await ctx.db.query('UPDATE video_comments SET lang = $2 WHERE id = $1', [c.id, c.lang]);
        }
      }
      // Top (NEW UPDATE, owner 2026-12-18): most liked and replied to first. Reactions stay private (L23), so only the
      // place in the order leaves the server, never a count.
      const ranks = new Map<string, number>();
      if (order === 'top') {
        const tops = fetched.filter((c) => !c.parent_id && c.status === 'shown').map((c) => c.id);
        const liked = tops.length ? await ctx.db.query<{ comment_id: string; n: number }>('SELECT comment_id, count(*)::int AS n FROM comment_reactions WHERE comment_id = ANY($1) GROUP BY comment_id', [tops]) : [];
        const score = new Map<string, number>(tops.map((id) => [id, 0]));
        for (const r of liked) score.set(r.comment_id, (score.get(r.comment_id) ?? 0) + r.n);
        for (const c of fetched) if (c.parent_id && c.status === 'shown' && score.has(c.parent_id)) score.set(c.parent_id, score.get(c.parent_id)! + 1);
        const newest = new Map(fetched.map((c) => [c.id, new Date(c.at).getTime()]));
        [...score.entries()].sort((a, b) => b[1] - a[1] || newest.get(b[0])! - newest.get(a[0])!).forEach(([id], k) => ranks.set(id, k));
      }
      const myHandle = order === 'toYou' ? ((await ctx.db.query<{ username: string | null }>("SELECT name AS username FROM usernames WHERE owner_id = $1 AND status = 'current'", [userId]))[0]?.username ?? null) : null;
      const threads = orderThreads(
        fetched.map((c) => ({ ...c, at: iso(c.at)!, parentId: c.parent_id, authorId: c.user_id, replyToId: c.reply_to, mentionsMe: myHandle ? mentionsIn(c.words).includes(myHandle.toLowerCase()) : false, rank: ranks.get(c.id) ?? null })),
        { order, me: userId, creatorId: v.owner_id, pinnedId },
      );
      const placed = new Set(threads.flatMap((t) => [t.top.id, ...t.replies.map((r) => r.id)]));
      const rows = [...threads.flatMap((t) => [t.top, ...t.replies]), ...fetched.filter((c) => !placed.has(c.id)).map((c) => ({ ...c, at: iso(c.at)! }))];
      const now = ctx.now();
      // Seen by someone other than its writer: from now on, an edit shows Edited (owner, 2026-12-09, improvement 2).
      const unseen = rows.filter((c) => c.user_id !== userId && !c.first_seen_at).map((c) => c.id);
      if (unseen.length) await ctx.db.query('UPDATE video_comments SET first_seen_at = $2 WHERE id = ANY($1) AND first_seen_at IS NULL', [unseen, now.toISOString()]);
      const who = await people(ctx.db, [...new Set(rows.flatMap((r) => (r.reply_to ? [r.user_id, r.reply_to] : [r.user_id])))], now);
      // Tappable @mentions: only handles that open someone for this viewer (old handles map to the current one).
      const links = await linkable(ctx.db, userId, rows.map((r) => r.words));
      // Writers who keep their words as written get no "See in …" under their comments (RATING creator choices).
      const writers = readerLang && ctx.providers.translate ? await mineChoices(ctx.db, rows.map((r) => r.user_id)) : new Map();
      // Reactions on comments stay private (L23): you see your own; the writer sees totals and kinds from 5, never who.
      const ids = rows.map((r) => r.id);
      const myReactions = new Map((await ctx.db.query<{ comment_id: string; kind: string }>('SELECT comment_id, kind FROM comment_reactions WHERE user_id = $1 AND comment_id = ANY($2)', [userId, ids])).map((r) => [r.comment_id, r.kind]));
      const mineIds = rows.filter((r) => r.user_id === userId).map((r) => r.id);
      const kinds = mineIds.length ? await ctx.db.query<{ comment_id: string; kind: string; n: number }>('SELECT comment_id, kind, count(*)::int AS n FROM comment_reactions WHERE comment_id = ANY($1) GROUP BY comment_id, kind', [mineIds]) : [];
      // A photo, sound file, video or sticker: others see media only once YuhShi has shown it (comment-media.ts).
      const attached = await attachmentsFor(ctx.db, userId, rows);
      const covers = await coversOf(ctx.db, 'comment', rows.map((r) => r.id));
      const totalsFor = (id: string) => {
        const k = kinds.filter((r) => r.comment_id === id);
        const total = k.reduce((n, r) => n + r.n, 0);
        return total >= FROM ? { total, kinds: Object.fromEntries(k.sort((a, b) => b.n - a.n).map((r) => [r.kind, r.n])) } : null;
      };
      return reply.send({
        ok: true,
        setting: v.comments,
        held: v.hold_comments,
        order,
        pinnedId,
        creatorId: v.owner_id,
        canPin: owner,
        // "See in English" (B23): offered only with a translation engine, for comments in another language.
        translates: Boolean(ctx.providers.translate) && readerLang !== null,
        links,
        comments: rows.map((c) => {
          const mine = c.user_id === userId;
          const left = mine ? editSecondsLeft(iso(c.at)!, now) : 0;
          // A removed top comment keeps its place for its replies: no words, no name.
          if (c.status === 'removed') return { id: c.id, words: '', status: 'removed', at: iso(c.at), person: null, mine: false, edited: false, parentId: null, replyTo: null };
          const { hide, ...kind } = coverOf(covers.get(c.id), mine);
          return {
            id: c.id,
            words: hide ? '' : c.words,
            ...kind,
            status: c.status,
            at: iso(c.at),
            person: who.get(c.user_id) ?? null,
            mine,
            creator: c.user_id === v.owner_id,
            ...(readerLang && ctx.providers.translate && c.lang && c.lang !== 'und' && c.lang !== readerLang ? (writers.get(c.user_id)?.translate === false ? { keepsWords: true } : { lang: c.lang }) : {}),
            ...(ranks.has(c.id) ? { rank: ranks.get(c.id) } : {}),
            parentId: c.parent_id,
            // "Replying to @name": the person answered, unless they have since become blocked either way (then plain).
            replyTo: c.reply_to ? (who.get(c.reply_to) ?? null) : null,
            edited: showsEdited({ editedAt: c.edited_at ? iso(c.edited_at) : null, firstSeenAt: c.first_seen_at ? iso(c.first_seen_at) : null }),
            ...(mine ? { editSeconds: c.edits < EDITS.words.maxEdits ? left : 0, editsLeft: Math.max(0, EDITS.words.maxEdits - c.edits) } : {}),
            ...(mine ? { reactions: totalsFor(c.id) } : { reaction: myReactions.get(c.id) ?? null }),
            ...(attached.has(c.id) && !hide ? { attachment: attached.get(c.id) } : {}),
          };
        }),
      });
    });
    // Pin one YuhComment to the top (owner, 2026-12-17; registers/video.v1.json comments.pin): the creator only, one shown
    // top comment, never across a block; null unpins. Every pin and unpin is kept for safety review.
    app.post<{ Params: { id: string }; Body: { commentId?: unknown } }>('/v1/videos/:id/pin', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || v.owner_id !== userId || v.status === 'deleted') return fail(reply, 'notFound', 'This video isn’t available.');
      const id = req.body?.commentId;
      if (id === null) {
        if (v.pinned_comment_id) await unpin(ctx, v.id, v.pinned_comment_id, userId);
        return reply.send({ ok: true, pinnedId: null });
      }
      const c = typeof id === 'string' && isId(id, 'comment') ? (await ctx.db.query<{ id: string; user_id: string; status: string; parent_id: string | null }>('SELECT id, user_id, status, parent_id FROM video_comments WHERE id = $1 AND video_id = $2', [id, v.id]))[0] : undefined;
      if (!c || c.status !== 'shown' || (c.user_id !== userId && (await blockedEitherWay(ctx.db, userId, c.user_id)))) return fail(reply, 'notFound', 'This YuhComment isn’t available.');
      if (c.parent_id) return fail(reply, 'invalid', 'Pin a YuhComment, not a YuhReply.', { field: 'commentId' });
      await ctx.db.transaction(async (tx) => {
        await tx.query('UPDATE video_posts SET pinned_comment_id = $2 WHERE id = $1', [v.id, c.id]);
        await tx.query("INSERT INTO comment_pins (video_id, comment_id, by_id, action, at) VALUES ($1, $2, $3, 'pin', $4)", [v.id, c.id, userId, ctx.now().toISOString()]);
      });
      return reply.send({ ok: true, pinnedId: c.id });
    });

    // "See in English" (B23 typed-text translation, owner 2026-12-17): a comment in the reader's language, kept per
    // language until its words change. Only for people who may see the comment; nothing without an engine.
    app.post<{ Params: { id: string; commentId: string }; Body: { to?: unknown } }>('/v1/videos/:id/comments/:commentId/translate', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const T = ctx.providers.translate;
      if (!T) return fail(reply, 'unavailable', 'Translation isn’t available yet.');
      const to = typeof req.body?.to === 'string' && /^[a-z]{2,3}$/.test(req.body.to) ? req.body.to : null;
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      const v = await postFor(ctx.db, req.params.id);
      const c = v && isId(req.params.commentId, 'comment') ? (await ctx.db.query<{ id: string; user_id: string; words: string; status: string; lang: string | null }>('SELECT id, user_id, words, status, lang FROM video_comments WHERE id = $1 AND video_id = $2', [req.params.commentId, v.id]))[0] : undefined;
      if (!v || !c || !(await maySee(ctx.db, userId, v)) || (c.status !== 'shown' && c.user_id !== userId) || (await blockedEitherWay(ctx.db, userId, c.user_id)) || coverOf((await coversOf(ctx.db, 'comment', [c.id])).get(c.id), c.user_id === userId).hide) return fail(reply, 'notFound', 'This YuhComment isn’t available.');
      // RATING: a translation many people called offensive is hidden for everyone until it is fixed; the original shows.
      if (await translationHidden(ctx.db, 'comments', c.id, to)) return reply.send({ ok: true, hidden: true, lang: to, from: c.lang });
      // The writer's own choices (RATING creator choices): no translation when they keep their words as written, and
      // their kept words (names, brand words, songs) stay as written in every translation.
      const mine = (await mineChoices(ctx.db, [c.user_id])).get(c.user_id) ?? { translate: true, keep: [] };
      if (!mine.translate) return reply.send({ ok: true, keepsWords: true, from: c.lang });
      const kept = (await ctx.db.query<{ words: string; source: string }>('SELECT words, source FROM comment_translations WHERE comment_id = $1 AND lang = $2', [c.id, to]))[0];
      if (kept && kept.source === c.words) return reply.send({ ok: true, words: kept.words, lang: to, from: c.lang, ...((await improvedFor(ctx.db, userId, c.id, to)) ? { improved: true } : {}) });
      let words: string;
      try {
        words = await T.translate(c.words, c.lang && c.lang !== 'und' ? c.lang : null, to, mine.keep);
      } catch {
        return fail(reply, 'unavailable', 'Translation isn’t available right now. Try again soon.');
      }
      await ctx.db.query('INSERT INTO comment_translations (comment_id, lang, words, source, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (comment_id, lang) DO UPDATE SET words = $3, source = $4, at = $5', [c.id, to, words, c.words, ctx.now().toISOString()]);
      return reply.send({ ok: true, words, lang: to, from: c.lang });
    });

    // Which @handles typed in the comment box will reach someone, so the box shows them as a person while they are typed
    // (owner, 2026-12-11: "you can as well manually type the mention @username and it still highlights the person").
    // The same rule as sending: a keep-up either way, or the person being replied to; blocked people never, and a
    // block is never revealed (a refused handle just stays plain words).
    app.post<{ Params: { id: string }; Body: { names?: unknown; replyTo?: unknown } }>('/v1/videos/:id/mentions', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || !(await maySee(ctx.db, userId, v))) return fail(reply, 'notFound', 'This video isn’t available.');
      const names = askedNames(req.body?.names);
      const replyTo = typeof req.body?.replyTo === 'string' && isId(req.body.replyTo, 'comment')
        ? ((await ctx.db.query<{ user_id: string }>('SELECT user_id FROM video_comments WHERE id = $1 AND video_id = $2', [req.body.replyTo, v.id]))[0]?.user_id ?? null)
        : null;
      if (!names.length) return reply.send({ ok: true, names: [], cannot: [] });
      return reply.send({ ok: true, ...(await mentionHints(ctx.db, userId, names, replyTo)) });
    });

    // The same hints for a video's own words while they are written (post screen, editing): no video yet, no replies.
    app.post<{ Body: { names?: unknown } }>('/v1/me/mentions', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const names = askedNames(req.body?.names);
      if (!names.length) return reply.send({ ok: true, names: [], cannot: [] });
      return reply.send({ ok: true, ...(await mentionHints(ctx.db, userId, names)) });
    });
    app.post<{ Params: { id: string; commentId: string }; Body: { action?: unknown; words?: unknown; editedAt?: unknown } }>('/v1/videos/:id/comments/:commentId', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      const c = v ? (await ctx.db.query<{ user_id: string; status: string; words: string; at: string | Date; edits: number; first_seen_at: string | Date | null; reply_to: string | null; attachment_kind: string | null }>('SELECT user_id, status, words, at, edits, first_seen_at, reply_to, attachment_kind FROM video_comments WHERE id = $1 AND video_id = $2', [req.params.commentId, v.id]))[0] : undefined;
      if (!v || !c || (v.owner_id !== userId && c.user_id !== userId)) return fail(reply, 'notFound', 'This YuhComment isn’t available.');
      const action = req.body?.action;
      // Edit your own words: within 15 minutes, at most 5 times; the server decides (owner, 2026-12-09).
      if (action === 'edit') {
        if (c.user_id !== userId) return fail(reply, 'forbidden', 'Only the person who wrote a YuhComment can edit it.');
        const now = ctx.now();
        const editedAt = typeof req.body?.editedAt === 'string' && !Number.isNaN(Date.parse(req.body.editedAt)) ? new Date(req.body.editedAt) : now;
        const allowed = canEditWords({ sentAt: iso(c.at)!, editedAt: (editedAt > now ? now : editedAt).toISOString(), receivedAt: now.toISOString(), edits: c.edits });
        if (!allowed.ok) {
          const why = allowed.reason === 'limit' ? `A comment can be edited ${EDITS.words.maxEdits} times. You can delete it and write a new one.` : `Comments can be edited for ${EDITS.words.editMinutes} minutes. You can delete it and write a new one.`;
          return fail(reply, 'forbidden', why, { field: 'words' });
        }
        const words = typeof req.body?.words === 'string' ? req.body.words.trim() : '';
        if (!words && !c.attachment_kind) return fail(reply, 'invalid', 'Write a YuhComment first.', { field: 'words' });
        if ([...words].length > P.commentMaxChars) return fail(reply, 'invalid', `Keep comments under ${P.commentMaxChars} characters.`, { field: 'words' });
        if (offPlatformWords(words)) return fail(reply, 'invalid', 'YuhComments can’t share phone numbers, addresses, other apps or payment details. People meet you on YuhShi.', { field: 'words' });
        if (hashtagsIn(words).tags.length) return fail(reply, 'invalid', 'Hashtags aren’t used in YuhComments.', { field: 'words' });
        const mention = await mentionProblem(ctx.db, userId, words, c.reply_to);
        if (mention) return fail(reply, 'forbidden', mention, { field: 'words' });
        if (words === c.words) return reply.send({ ok: true, edited: false, editsLeft: EDITS.words.maxEdits - c.edits });
        await ctx.db.transaction(async (tx) => {
          // The earlier words are kept 30 days for safety review only, never shown.
          await tx.query('INSERT INTO word_versions (id, kind, subject_id, owner_id, words, saved_at) VALUES ($1, $2, $3, $4, $5, $6)', [newId('event', now.getTime()), 'comment', req.params.commentId, userId, JSON.stringify({ words: c.words }), now.toISOString()]);
          await tx.query('UPDATE video_comments SET words = $2, edits = edits + 1, edited_at = $3 WHERE id = $1', [req.params.commentId, words, editedAt.toISOString()]);
          await markWords(tx as unknown as Db, { kind: 'comment', id: req.params.commentId, userId, words, now });
        });
        return reply.send({ ok: true, edited: showsEdited({ editedAt: editedAt.toISOString(), firstSeenAt: c.first_seen_at ? iso(c.first_seen_at) : null }), editsLeft: allowed.left });
      }
      if (action === 'approve' && v.owner_id === userId) {
        await ctx.db.query("UPDATE video_comments SET status = 'shown' WHERE id = $1", [req.params.commentId]);
        // Held replies and mentions are told once the creator lets them show.
        if (c.status === 'waiting') await tellAboutComment(ctx.db, { id: req.params.commentId, videoId: v.id, userId: c.user_id, words: c.words, replyTo: c.reply_to, now: ctx.now() });
      }
      else if (action === 'remove') {
        // A top comment with replies becomes "Comment removed" and the replies stay (owner, 2026-12-09).
        const kept = await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM video_comments WHERE parent_id = $1', [req.params.commentId]);
        await ctx.db.query('DELETE FROM comment_reactions WHERE comment_id = $1', [req.params.commentId]);
        // Its photo, sound file or video goes with it (kept as long as the comment, never longer).
        await dropCommentMedia(ctx, { commentId: req.params.commentId });
        // A pinned comment stops being pinned when it goes (registers/video.v1.json comments.pin).
        if (v.pinned_comment_id === req.params.commentId) await unpin(ctx, v.id, req.params.commentId, userId);
        await ctx.db.query('DELETE FROM comment_translations WHERE comment_id = $1', [req.params.commentId]);
        if ((kept[0]?.n ?? 0) > 0) await ctx.db.query("UPDATE video_comments SET status = 'removed', words = '', attachment_kind = NULL, attachment_id = NULL WHERE id = $1", [req.params.commentId]);
        else await ctx.db.query('DELETE FROM video_comments WHERE id = $1', [req.params.commentId]);
      }
      else return fail(reply, 'invalid', 'Choose approve or remove.', { field: 'action' });
      return reply.send({ ok: true });
    });

    // Keep up with: the person's own list, and how many keep up with them only from 5 (never who).
    // People they don't want to be reminded of are left out; ?all=1 has them, for choosing who may not see something.
    app.get<{ Querystring: { all?: string } }>('/v1/me/keep-up', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const mine = await ctx.db.query<{ creator_id: string }>(
        `SELECT k.creator_id FROM keep_up k WHERE k.user_id = $1 AND ${notHidden('k.creator_id')} AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = k.creator_id) OR (b.blocker_id = k.creator_id AND b.blocked_id = $1)) ORDER BY k.at DESC`,
        [userId],
      );
      const away = req.query.all ? new Set<string>() : await awayFor(ctx.db, userId);
      const who = await people(ctx.db, mine.map((r) => r.creator_id).filter((id) => !away.has(id)), ctx.now());
      const n = (await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM keep_up WHERE creator_id = $1', [userId]))[0]?.n ?? 0;
      return reply.send({ ok: true, keepingUpWith: mine.map((r) => who.get(r.creator_id)).filter(Boolean), withYou: n >= KEEP_UP_FROM ? n : null });
    });

    // Staff: the videos a person looks at (a new account's first public videos, anything held, look-again requests).
    app.get('/internal/v1/videos/review', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      // Never a reviewer's own video; held ones (a check flagged them) first, then the oldest.
      const rows = await ctx.db.query<Post>("SELECT * FROM video_posts WHERE status IN ('review', 'held') AND owner_id <> $1 ORDER BY (status = 'held') DESC, created_at LIMIT 100", [staffId]);
      return reply.send({
        ok: true,
        items: rows.map((v) => ({
          id: v.id,
          format: v.format,
          seconds: Math.round(v.seconds),
          aspect: Math.round((v.width / v.height) * 1000) / 1000,
          title: v.title,
          description: v.description,
          country: v.country,
          visibility: v.visibility,
          why: v.appealed ? 'look-again' : v.status === 'held' ? 'held' : 'first-public',
          rule: v.rule,
          submittedAt: iso(v.created_at),
          // A text YuhYarn: its words and card instead of a file.
          card: v.card ?? null,
        })),
      });
    });
    app.get<{ Params: { id: string } }>('/internal/v1/videos/:id/file', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      const served = v && ['review', 'held', 'removed', 'posted'].includes(v.status) ? await serveStored(req, reply, ctx.files, v.copies.main.key, v.copies.main.type) : null;
      return served ?? fail(reply, 'notFound', 'There is nothing here.');
    });
    app.post<{ Params: { id: string }; Body: { outcome?: unknown; rule?: unknown } }>('/internal/v1/videos/:id/review', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const v = await postFor(ctx.db, req.params.id);
      if (!v || !['review', 'held'].includes(v.status) || v.owner_id === staffId) return fail(reply, 'notFound', 'This video isn’t waiting for a review.');
      const outcome = req.body?.outcome;
      // The rule comes from the translated Community Guidelines list, so the creator reads it in their language.
      const rule = typeof req.body?.rule === 'string' && safety.guidelines.some((g) => g.id === req.body.rule) ? req.body.rule : null;
      if (outcome !== 'post' && outcome !== 'remove') return fail(reply, 'invalid', 'Choose post or remove.', { field: 'outcome' });
      if (outcome === 'remove' && !rule) return fail(reply, 'invalid', 'Choose the Community Guideline it breaks.', { field: 'rule' });
      const now = ctx.now();
      await ctx.db.transaction(async (tx) => {
        await tx.query('UPDATE video_posts SET reviewed_by = $2 WHERE id = $1', [v.id, staffId]);
        if (outcome === 'post') {
          await tx.query('UPDATE video_posts SET rule = NULL, reason = NULL, removed_at = NULL WHERE id = $1', [v.id]);
          await post(tx, v, now);
          // Looked at again and fine after all: the violation goes with it.
          await undoFor(tx as unknown as Db, 'post', v.id, now);
        } else {
          await removeVideo(tx, v, now, rule!, null);
          // Looked at again and still away: it was counted the first time.
          const before = await tx.query("SELECT 1 FROM decisions WHERE what = 'post' AND subject_id = $1 AND reversed_at IS NULL", [v.id]);
          if (!before.length) await violate(tx as unknown as Db, { userId: v.owner_id, rule: rule!, what: 'post', subjectId: v.id, by: staffId, already: true }, now);
        }
      });
      return reply.send({ ok: true });
    });
  };
}

/** Ends a pin (the comment went, or the creator unpinned it), keeping the history. */
async function unpin(ctx: { db: Db; now: () => Date }, videoId: string, commentId: string, byId: string): Promise<void> {
  await ctx.db.query('UPDATE video_posts SET pinned_comment_id = NULL WHERE id = $1 AND pinned_comment_id = $2', [videoId, commentId]);
  await ctx.db.query("INSERT INTO comment_pins (video_id, comment_id, by_id, action, at) VALUES ($1, $2, $3, 'unpin', $4)", [videoId, commentId, byId, ctx.now().toISOString()]);
}
