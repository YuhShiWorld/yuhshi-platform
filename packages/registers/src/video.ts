// YuhShi Video (Master Blueprint L28): YuhGlints, YuhYarns and YuhLessons. Its own entry point so the app's first
// download stays small: video screens load it when they open.
import videoRegister from '../../../registers/video.v1.json';

export const video = videoRegister;
export type VideoFormatId = (typeof videoRegister.formats)[number]['id'];
export type VideoFormat = (typeof videoRegister.formats)[number];
export type QualitySetting = (typeof videoRegister.quality.settings)[number]['id'];
export type RenditionId = (typeof videoRegister.renditions)[number]['id'];

/** One format by id; throws for an id that is not in the register. */
export function videoFormat(id: string): VideoFormat {
  const f = videoRegister.formats.find((x) => x.id === id);
  if (!f) throw new Error(`Unknown video format: ${id}`);
  return f;
}

/** Why a length can't be posted in a format, or null when it can. Suggested lengths are only tips. */
export function lengthProblem(format: VideoFormatId, seconds: number): { reason: 'too-short' | 'too-long'; limit: number } | null {
  const f = videoFormat(format);
  if (seconds < f.minSeconds) return { reason: 'too-short', limit: f.minSeconds };
  if (seconds > f.maxSeconds + 0.5) return { reason: 'too-long', limit: f.maxSeconds };
  return null;
}

/** Where an automatic or suggested thumbnail is looked for: these shares of the video's length (NEW UPDATE, owner 2026-12-18). */
export const THUMBNAIL_CANDIDATES = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85] as const;

/**
 * How good a frame is as a thumbnail, from its grey values (0 to 255): detail (how much the light varies) counts
 * most, and frames that are almost black or almost white are pushed down. Higher is better. Used by YuhShi's server
 * for the automatic thumbnail and by the app to suggest frames, so both choose alike.
 */
export function thumbnailScore(grey: ArrayLike<number>): number {
  const n = grey.length;
  if (!n) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += grey[i]!;
  const mean = sum / n;
  let v = 0;
  for (let i = 0; i < n; i++) v += (grey[i]! - mean) ** 2;
  return Math.sqrt(v / n) * (mean < 40 || mean > 215 ? 0.3 : 1);
}

/** The formats a video of this length can be posted as, shortest first. */
export function formatsFor(seconds: number): VideoFormatId[] {
  return videoRegister.formats.filter((f) => !lengthProblem(f.id, seconds)).map((f) => f.id);
}

/** The setting for anyone who has not chosen: Balanced (owner, 2026-12-03). */
export function defaultQuality(): QualitySetting {
  return videoRegister.quality.settings.find((s) => s.default)!.id;
}

/**
 * The size a player asks for: never above the setting's limit for the connection, Lite's own default on Lite, and
 * only a size that exists (sizes made on demand fall back to the next one down until they are made).
 */
export function renditionFor(opts: { setting: QualitySetting; mobileData: boolean; lite: boolean; made?: readonly RenditionId[] }): RenditionId {
  const made = opts.made ?? videoRegister.renditions.filter((r) => r.made === 'at-first').map((r) => r.id);
  const sized = videoRegister.renditions.filter((r) => r.height > 0).sort((a, b) => b.height - a.height);
  const want = opts.lite
    ? Number(videoRegister.quality.lite.default.replace('p', ''))
    : (() => {
        const s = videoRegister.quality.settings.find((x) => x.id === opts.setting)!;
        return opts.mobileData ? s.maxHeightOnMobileData : s.maxHeight;
      })();
  const pick = sized.find((r) => r.height <= want && made.includes(r.id)) ?? sized.filter((r) => made.includes(r.id)).at(-1)!;
  return pick.id;
}

/** About how many megabytes a video uses at a size, said before it plays (rounded up to a tenth). */
export function dataEstimateMb(seconds: number, rendition: RenditionId): number {
  const r = videoRegister.renditions.find((x) => x.id === rendition)!;
  return Math.ceil(((r.streamMbps * seconds) / 8) * 10) / 10;
}

/** About how many megabytes a whole set uses, for "This set uses about 18 MB". */
export function setEstimateMb(lengths: readonly number[], rendition: RenditionId): number {
  return Math.ceil(lengths.reduce((n, s) => n + dataEstimateMb(s, rendition), 0));
}

// Captions and dual captions (registers/video.v1.json captions). Shared by the server, which checks them, and the
// app, which writes and shows them, so both read the same limits.
const C = videoRegister.captions;

/**
 * One caption line: from `s` to `e` seconds into the video. `k`, when there, lists the key words the creator marked
 * (positions of the words in `t`, counted from 0, at most `keyWords`), which show in YuhShi Living Teal (owner, 2026-12-11).
 */
/**
 * One caption line: start and end in seconds, the words, the creator's key words (indexes) and, when speech
 * recognition timed them, when each word is said (seconds, one per word, in order, inside the line).
 */
export type Cue = { s: number; e: number; t: string; k?: number[]; w?: number[] };
export type CaptionTrack = { lang: string; made: 'creator' | 'machine'; cues: Cue[] };
/** The first track is the video's own language; a second track, if any, is another language with the same purpose. */
export type Captions = { tracks: CaptionTrack[] };

export type CaptionProblem = 'shape' | 'language' | 'too-many' | 'empty' | 'too-long-line' | 'timing' | 'overlap' | 'past-end';

const LANG = /^[a-z]{2,3}(-[A-Z][a-z]{3})?$/;

/**
 * Checks and tidies captions for a video of `seconds`: at most two tracks in different languages, each line short
 * enough to read in two lines, shown long enough to read and never past the end, in order without overlaps.
 * Returns the tidy copy (times rounded to tenths, words trimmed) or why it can't be used.
 */
export function cleanCaptions(input: unknown, seconds: number): { ok: true; captions: Captions } | { ok: false; problem: CaptionProblem } {
  const no = (problem: CaptionProblem) => ({ ok: false as const, problem });
  if (!input || typeof input !== 'object' || !Array.isArray((input as { tracks?: unknown }).tracks)) return no('shape');
  const raw = (input as { tracks: unknown[] }).tracks;
  if (raw.length === 0) return no('empty');
  if (raw.length > C.tracks) return no('too-many');
  const tracks: CaptionTrack[] = [];
  const langs = new Set<string>();
  for (const t of raw) {
    if (!t || typeof t !== 'object') return no('shape');
    const { lang, made, cues } = t as { lang?: unknown; made?: unknown; cues?: unknown };
    if (typeof lang !== 'string' || !LANG.test(lang) || langs.has(lang)) return no('language');
    langs.add(lang);
    if (made !== 'creator' && made !== 'machine') return no('shape');
    if (!Array.isArray(cues)) return no('shape');
    if (cues.length === 0) return no('empty');
    if (cues.length > C.maxCues) return no('too-many');
    const tidy: Cue[] = [];
    for (const c of cues) {
      if (!c || typeof c !== 'object') return no('shape');
      const { s, e, t: words, k, w } = c as { s?: unknown; e?: unknown; t?: unknown; k?: unknown; w?: unknown };
      if (typeof s !== 'number' || typeof e !== 'number' || !Number.isFinite(s) || !Number.isFinite(e) || typeof words !== 'string') return no('shape');
      const text = words.replace(/\s+/g, ' ').trim();
      if (!text) return no('empty');
      if ([...text].length > C.maxCueChars) return no('too-long-line');
      const cue: Cue = { s: Math.round(s * 10) / 10, e: Math.round(e * 10) / 10, t: text };
      if (k !== undefined) {
        const count = text.split(' ').length;
        if (!Array.isArray(k) || k.length > C.keyWords || new Set(k).size !== k.length || !k.every((i) => Number.isInteger(i) && i >= 0 && i < count)) return no('shape');
        if (k.length) cue.k = [...(k as number[])].sort((a, b) => a - b);
      }
      if (cue.s < 0 || cue.e - cue.s < C.minCueSeconds - 1e-9 || cue.e - cue.s > C.maxCueSeconds + 1e-9) return no('timing');
      if (w !== undefined) {
        const count = text.split(' ').length;
        if (!Array.isArray(w) || w.length !== count || !w.every((x) => typeof x === 'number' && Number.isFinite(x))) return no('shape');
        const at = (w as number[]).map((x) => Math.round(x * 100) / 100);
        if (at.some((x, i) => x < cue.s - 1e-9 || x >= cue.e + 1e-9 || (i > 0 && x < at[i - 1]!))) return no('timing');
        cue.w = at;
      }
      if (cue.e > seconds + 0.5) return no('past-end');
      const before = tidy[tidy.length - 1];
      if (before && cue.s < before.e - 1e-9) return no('overlap');
      tidy.push(cue);
    }
    tracks.push({ lang, made, cues: tidy });
  }
  return { ok: true, captions: { tracks } };
}

/** All the words in captions, for the text check. */
export function captionWords(c: Captions): string {
  return c.tracks.flatMap((t) => t.cues.map((x) => x.t)).join('\n');
}

/** The line showing at `time`, or null between lines. */
export function cueAt(track: CaptionTrack | null | undefined, time: number): Cue | null {
  if (!track) return null;
  return track.cues.find((c) => time >= c.s && time < c.e) ?? null;
}

/** A run of caption words to draw together; `key` when the creator marked them as key words. */
/** A word to draw: its text (a word after the first in its row starts with its space), key word or not, its index. */
export type CaptionPiece = { t: string; key: boolean; i: number };

const BREAK_AFTER = /[,.;:!?…،؛。、，！？]$/u;

/**
 * A caption line as rows to draw (owner, 2026-12-11, YouTube style): as few rows as fit `maxChars` characters each
 * (two for any line the register allows), balanced so the rows are close in length, preferring to break after
 * punctuation, never inside a word. Writing without spaces (Chinese, Japanese, Thai) is split by characters. Each row
 * is a list of words; a word after the first in its row starts with its space.
 */
export function captionRows(cue: Pick<Cue, 't' | 'k'>, maxChars: number = C.maxLineChars): CaptionPiece[][] {
  const text = cue.t.replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const keys = new Set(cue.k ?? []);
  const words = text.split(' ');
  const max = Math.max(4, Math.floor(maxChars));
  const len = (w: string) => [...w].length;
  const total = len(text);
  if (total <= max) return [piecesOf(words, 0, keys)];
  if (words.length === 1) {
    // No spaces: even rows of characters.
    const chars = [...text];
    const n = Math.ceil(chars.length / max);
    const size = Math.ceil(chars.length / n);
    const out: CaptionPiece[][] = [];
    for (let i = 0; i < chars.length; i += size) out.push([{ t: chars.slice(i, i + size).join(''), key: keys.has(0), i: 0 }]);
    return out;
  }
  const rows = Math.ceil(total / max);
  // Best split of the words into `rows` rows: the sum of squared distances from an even share, a big cost for a row
  // over the limit, and a small reward for ending a row on punctuation.
  const target = total / rows;
  const sizes = words.map(len);
  const span = (a: number, b: number) => sizes.slice(a, b).reduce((n, x) => n + x, 0) + (b - a - 1);
  const cost = (a: number, b: number, last: boolean) => {
    const l = span(a, b);
    return (l - target) ** 2 + (l > max ? 10000 * (l - max) : 0) - (!last && BREAK_AFTER.test(words[b - 1]!) ? target * 2 : 0);
  };
  const n = words.length;
  const best: number[][] = Array.from({ length: rows + 1 }, () => Array(n + 1).fill(Infinity));
  const from: number[][] = Array.from({ length: rows + 1 }, () => Array(n + 1).fill(-1));
  best[0]![0] = 0;
  for (let r = 1; r <= rows; r++) {
    for (let b = r; b <= n; b++) {
      for (let a = r - 1; a < b; a++) {
        if (best[r - 1]![a] === Infinity) continue;
        const c = best[r - 1]![a]! + cost(a, b, r === rows);
        if (c < best[r]![b]!) {
          best[r]![b] = c;
          from[r]![b] = a;
        }
      }
    }
  }
  const cuts: number[] = [n];
  for (let r = rows, b = n; r > 0; r--) {
    b = from[r]![b]!;
    cuts.unshift(b);
  }
  const out: CaptionPiece[][] = [];
  for (let i = 0; i < cuts.length - 1; i++) out.push(piecesOf(words.slice(cuts[i], cuts[i + 1]), cuts[i]!, keys));
  return out;
}

function piecesOf(words: string[], first: number, keys: Set<number>): CaptionPiece[] {
  return words.map((word, i) => ({ t: i ? ` ${word}` : word, key: keys.has(first + i), i: first + i }));
}

/**
 * When each word of a line appears (owner, 2026-12-11: word by word, as it is said): the times speech recognition gave,
 * or, without them, spread over the first part of the line by length, so the whole line is up a while to read.
 */
export function wordStarts(cue: Pick<Cue, 's' | 'e' | 't' | 'w'>): number[] {
  const words = cue.t.replace(/\s+/g, ' ').trim().split(' ');
  if (cue.w && cue.w.length === words.length) return cue.w;
  const lengths = words.map((x) => [...x].length + 1);
  const total = lengths.reduce((n, x) => n + x, 0);
  const span = Math.min((cue.e - cue.s) * C.wordRevealShare, total / C.readingCharsPerSecond);
  let before = 0;
  return lengths.map((l) => {
    const at = cue.s + (span * before) / total;
    before += l;
    return Math.round(at * 100) / 100;
  });
}

/** The video's own line and, for dual captions, the line in the viewer's language when there is one. */
export function captionTracksFor(c: Captions | null | undefined, viewerLang: string): { first: CaptionTrack | null; second: CaptionTrack | null } {
  const first = c?.tracks[0] ?? null;
  const base = (l: string) => l.split('-')[0];
  const second = first && base(first.lang) !== base(viewerLang) ? (c!.tracks.find((t) => t !== first && base(t.lang) === base(viewerLang)) ?? null) : null;
  return { first, second };
}

/**
 * The one track a viewer sees (owner, 2026-12-11: one language, two lines only): their own language when the video has
 * it, otherwise the video's own words; `original` keeps the video's own words.
 */
export function captionTrackFor(c: Captions | null | undefined, viewerLang: string, original = false): CaptionTrack | null {
  const { first, second } = captionTracksFor(c, viewerLang);
  return original ? first : (second ?? first);
}

/** How long a new line should stay by default: long enough to read, within the register's limits. */
export function readingSeconds(text: string): number {
  const n = [...text.trim()].length;
  return Math.min(C.maxCueSeconds, Math.max(C.minCueSeconds * 2, Math.round((n / C.readingCharsPerSecond) * 10) / 10));
}

/** Captions as WebVTT, for a captions file beside a saved or shared video (Share Out improvement). */
export function toVtt(track: CaptionTrack): string {
  const stamp = (x: number) => {
    const ms = Math.round(x * 1000);
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
  };
  return ['WEBVTT', '', ...track.cues.flatMap((c) => [`${stamp(c.s)} --> ${stamp(c.e)}`, c.t.replace(/-->/g, '→'), ''])].join('\n');
}

/** The @usernames written in a comment, lower case, once each (usernames: a–z, 0–9, full stop, underscore). */
export function mentionsIn(words: string): string[] {
  const out = new Set<string>();
  for (const m of words.matchAll(/(^|[^\p{L}\p{N}_.@])@([a-z0-9._]{2,30})/giu)) out.add(m[2]!.toLowerCase().replace(/\.+$/, ''));
  return [...out];
}

/**
 * Whether a comment may mention someone (registers/video.v1.json comments.mentions, owner 2026-12-08 and 2026-12-09):
 * never across a block; always the person being replied to in a thread; anyone else only with a keep-up either way.
 */
export function mayMention(m: { blocked: boolean; repliedTo: boolean; keepUpEitherWay: boolean; self?: boolean }): boolean {
  if (m.self) return true;
  if (m.blocked) return false;
  if (m.repliedTo && videoRegister.comments.mentions.replyException) return true;
  return m.keepUpEitherWay;
}

/**
 * YuhBits (owner, 2026-12-08: "YuhBit everywhere"): the parts of one longer video, as times in it. A YuhGlint up to 105 s
 * is one video; 106 to 180 s is 2 YuhBits (about 90 s, then at least 15 s). A YuhYarn up to 70 s is one story; longer
 * is 60 s parts, up to 5. Null when the video is one part. Cuts move to a natural pause once the editor can find one.
 */
export function bitsFor(format: string, seconds: number): { start: number; end: number }[] | null {
  const f = videoRegister.formats.find((x) => x.id === format) as unknown as { bits?: { singleUpToSeconds: number; firstAboutSeconds: number; lastAtLeastSeconds: number }; story?: { singleUpToSeconds: number; partSeconds: number; maxParts: number } } | undefined;
  if (!f || !(seconds > 0)) return null;
  if (f.bits) {
    if (seconds <= f.bits.singleUpToSeconds + 0.5) return null;
    const cut = Math.min(f.bits.firstAboutSeconds, seconds - f.bits.lastAtLeastSeconds);
    return [{ start: 0, end: cut }, { start: cut, end: seconds }];
  }
  if (f.story) {
    if (seconds <= f.story.singleUpToSeconds + 0.5) return null;
    const n = Math.min(f.story.maxParts, Math.ceil(seconds / f.story.partSeconds - 1e-9));
    return Array.from({ length: n }, (_, i) => ({ start: i * f.story!.partSeconds, end: i === n - 1 ? seconds : (i + 1) * f.story!.partSeconds }));
  }
  return null;
}

/**
 * The orders a reader can choose for YuhComments. Top (NEW UPDATE, owner 2026-12-18, replacing "no Top"): the
 * YuhComments most liked and replied to first, worked out on the server and sent only as a place in the order, never a
 * number; Newest one tap away; the creator's first and Replies to you in the order button.
 */
export type CommentOrder = 'top' | 'newest' | 'creator' | 'toYou';

export function isCommentOrder(v: unknown): v is CommentOrder {
  return typeof v === 'string' && (videoRegister.comments.order.choices as readonly string[]).includes(v);
}

type Orderable = { id: string; at: string; parentId: string | null; authorId?: string | null; replyToId?: string | null; mentionsMe?: boolean; rank?: number | null };

/**
 * YuhComments in threads, in the chosen order (registers/video.v1.json comments.order and comments.pin, owner
 * 2026-12-11 and 2026-12-17): the pinned comment first, then top comments newest first (the creator's first, or the
 * threads that answer or mention you first); each thread's replies in the order they were written. The same on the
 * server and in the app.
 */
export function orderThreads<T extends Orderable>(list: readonly T[], o: { order?: CommentOrder; me?: string | null; creatorId?: string | null; pinnedId?: string | null } = {}): { top: T; replies: T[] }[] {
  const time = (c: T) => Date.parse(c.at) || 0;
  const repliesOf = (id: string) => list.filter((c) => c.parentId === id).sort((a, b) => time(a) - time(b));
  const lead = (top: T): number => {
    if (top.id === o.pinnedId) return 2;
    if (o.order === 'creator') return top.authorId && top.authorId === o.creatorId ? 1 : 0;
    if (o.order === 'toYou' && o.me) {
      const thread = [top, ...repliesOf(top.id)];
      return thread.some((c) => c.authorId !== o.me && (c.replyToId === o.me || c.mentionsMe)) ? 1 : 0;
    }
    return 0;
  };
  // Top: the server's place in the order (rank 0 first); comments without one after them, newest first.
  const ranked = (c: T) => (o.order === 'top' && typeof c.rank === 'number' ? c.rank : Number.MAX_SAFE_INTEGER);
  const tops = list.filter((c) => !c.parentId).sort((a, b) => lead(b) - lead(a) || ranked(a) - ranked(b) || time(b) - time(a));
  return tops.map((top) => ({ top, replies: repliesOf(top.id) }));
}

/** Times written in a comment ("0:42", "1:02:03") that fit inside the video, so they can jump the video there. */
export function commentTimes(words: string, seconds: number): { start: number; end: number; at: number }[] {
  const out: { start: number; end: number; at: number }[] = [];
  for (const m of words.matchAll(/(^|[^\d:])((?:(\d{1,2}):)?(\d{1,2}):(\d{2}))(?![\d:\p{L}]|\s?[ap]\.?m\b)/giu)) {
    const [h, mm, ss] = [Number(m[3] ?? 0), Number(m[4]), Number(m[5])];
    if (ss > 59 || (m[3] !== undefined && mm > 59)) continue;
    const at = h * 3600 + mm * 60 + ss;
    if (at > seconds) continue;
    const start = m.index! + m[1]!.length;
    out.push({ start, end: start + m[2]!.length, at });
  }
  return out;
}

/**
 * Kind Words (registers/video.v1.json comments.kindWords, owner 2026-12-17): whether words may land hard, so the bar
 * can ask "Want to say it another way?" once before posting. It never blocks; the server's own checks still apply.
 * Whole words or phrases only, any case, in the writer's language and English.
 */
export function mayLandHard(words: string, lang = 'en'): boolean {
  const seed = videoRegister.comments.kindWords.seed as Record<string, string[]>;
  const list = [...(seed[lang] ?? []), ...(lang === 'en' ? [] : (seed.en ?? []))];
  const text = ` ${words.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ')} `;
  return list.some((w) => text.includes(` ${w.toLowerCase()} `));
}
