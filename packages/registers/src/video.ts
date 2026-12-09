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

/** One caption line: from `s` to `e` seconds into the video. */
export type Cue = { s: number; e: number; t: string };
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
      const { s, e, t: words } = c as { s?: unknown; e?: unknown; t?: unknown };
      if (typeof s !== 'number' || typeof e !== 'number' || !Number.isFinite(s) || !Number.isFinite(e) || typeof words !== 'string') return no('shape');
      const text = words.replace(/\s+/g, ' ').trim();
      if (!text) return no('empty');
      if ([...text].length > C.maxCueChars) return no('too-long-line');
      const cue = { s: Math.round(s * 10) / 10, e: Math.round(e * 10) / 10, t: text };
      if (cue.s < 0 || cue.e - cue.s < C.minCueSeconds - 1e-9 || cue.e - cue.s > C.maxCueSeconds + 1e-9) return no('timing');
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

/** The video's own line and, for dual captions, the line in the viewer's language when there is one. */
export function captionTracksFor(c: Captions | null | undefined, viewerLang: string): { first: CaptionTrack | null; second: CaptionTrack | null } {
  const first = c?.tracks[0] ?? null;
  const base = (l: string) => l.split('-')[0];
  const second = first && base(first.lang) !== base(viewerLang) ? (c!.tracks.find((t) => t !== first && base(t.lang) === base(viewerLang)) ?? null) : null;
  return { first, second };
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
