/** Rule "video" (Master Blueprint L28): YuhGlints, YuhYarns and YuhLessons from one register. */
import { describe, expect, it } from 'vitest';
import reserved from '../../contracts/src/usernames.v1.reserved.json';
import { exchanges, names } from '../src/index';
import universal from '../../../registers/universal.v1.json';
import licences from '../../../registers/licences.v1.json';
import { dataEstimateMb, defaultQuality, formatsFor, lengthProblem, renditionFor, setEstimateMb, video, videoFormat, bitsFor } from '../src/video';

const MB = 1024 * 1024;

describe('rule "video" (L28)', () => {
  it('keeps the four formats, their longest lengths and upload limits, matching the YuhShi lengths', () => {
    expect(video.formats.map((f) => [f.id, f.name, f.minSeconds, f.maxSeconds, f.uploadMaxBytes / MB])).toEqual([
      ['glints', 'YuhGlints', 5, 180, 80],
      ['yarns', 'YuhYarns', 1, 300, 100],
      // YuhSagas (owner, 2026-12-18): longer uploads not from calls, 3 to 60 minutes and up to 2 GB.
      ['sagas', 'YuhSagas', 180, 3600, 2048],
      ['lessons', 'YuhLessons', 1, 1800, 810],
    ]);
    // Corrected lengths (owner, 2026-12-08, built 2026-12-09): a YuhGlint up to 3 min (one video up to 105 s, then 2
    // YuhBits); a YuhYarn a story up to 70 s, longer in 60 s YuhBits up to 5 (built 2026-12-10); a Deep YuhShi fits the longest YuhGlint.
    const len = Object.fromEntries(exchanges.lengths.map((l) => [l.id, l.seconds]));
    expect(len.classic).toBeLessThanOrEqual(videoFormat('glints').maxSeconds);
    expect(len.deep).toBeLessThanOrEqual(videoFormat('glints').maxSeconds);
    expect(videoFormat('glints').bits).toMatchObject({ singleUpToSeconds: 105, count: 2 });
    expect(videoFormat('yarns').story).toMatchObject({ lifetimeHours: 24, singleUpToSeconds: 70, partSeconds: 60, maxParts: 5 });
    expect(videoFormat('lessons').steps).toMatchObject({ oneLessonUnderSeconds: 600, stepMinSeconds: 300 });
    expect(videoFormat('lessons').course).toMatchObject({ minLessons: 3, minLessonSeconds: 300 });
    expect(videoFormat('lessons').division).toBe('YuhLearn');
    for (const f of video.formats) expect(f.suggestedSeconds[1]).toBeLessThanOrEqual(f.maxSeconds);
    for (const g of video.lengthGuide) for (const f of g.formats) expect(g.seconds[1]).toBeLessThanOrEqual(videoFormat(f).maxSeconds);
  });

  it('watches in sets that end: no auto-advance, a new set only on a tap, playing with sound at once (owner, 2026-12-03)', () => {
    expect(video.sets.size).toEqual({ glints: 20, yarns: 8, sagas: 8 });
    expect(video.sets).toMatchObject({ autoAdvance: false, newSetOnlyOnTap: true, startsMuted: false, captionsOnByDefault: true });
    expect(video.sets.autoplay).toMatchObject({ withSound: true, onOpen: true });
    expect(video.sets.minCountries).toBeGreaterThanOrEqual(2);
    expect(video.sets.maxFromOneCreator * 2).toBeLessThan(video.sets.size.yarns);
    expect(video.never).toEqual(expect.arrayContaining(['endless feed', 'auto-advance to the next video', 'a video tab', 'followers or follower counts', 'public likes or view counts', 'paid boosts or bought reach']));
  });

  it('starts everyone on Balanced with Data Saver by choice, never above 1080p or 30 frames a second, and preloads at most one video', () => {
    expect(defaultQuality()).toBe('balanced');
    expect(video.quality.settings.filter((s) => s.default)).toHaveLength(1);
    const saver = video.quality.settings.find((s) => s.id === 'data-saver')!;
    expect(saver).toMatchObject({ maxHeightOnMobileData: 360, stillFirstOnMobileData: false, preloadNext: false });
    // Nothing waits for a tap (owner, 2026-12-03).
    expect(video.quality.settings.every((s) => !s.stillFirstOnMobileData)).toBe(true);
    expect(Math.max(...video.renditions.map((r) => r.height))).toBe(video.encoding.maxHeight);
    expect(video.encoding).toMatchObject({ maxHeight: 1080, maxFps: 30, uploadHeight: 720, no4k: true });
    expect(video.quality.preloadAtMost).toBe(1);
  });

  it('makes only 240p, 360p, 720p and Listen only at first, with data figures that match their bitrates', () => {
    expect(video.renditions.filter((r) => r.made === 'at-first').map((r) => r.id)).toEqual(['240p', '360p', '720p', 'listen']);
    for (const r of video.renditions) {
      expect(Math.abs(r.mbPerMinute - (r.streamMbps * 60) / 8), r.id).toBeLessThanOrEqual(0.1);
      if ('videoKbps' in r && r.videoKbps) expect(r.streamMbps * 1000, r.id).toBeGreaterThanOrEqual(r.videoKbps[0]!);
    }
    // Lite asks for 144p; until 144p is made, 240p plays.
    expect(renditionFor({ setting: 'data-saver', mobileData: true, lite: true })).toBe('240p');
    expect(renditionFor({ setting: 'data-saver', mobileData: true, lite: true, made: ['144p', '240p', '360p', '720p', 'listen'] })).toBe('144p');
    expect(renditionFor({ setting: 'data-saver', mobileData: true, lite: false })).toBe('360p');
    expect(renditionFor({ setting: 'data-saver', mobileData: false, lite: false })).toBe('720p');
    // High Quality falls back to 720p until 1080p is made.
    expect(renditionFor({ setting: 'high', mobileData: false, lite: false })).toBe('720p');
    expect(renditionFor({ setting: 'high', mobileData: false, lite: false, made: ['240p', '360p', '720p', '1080p'] })).toBe('1080p');
  });

  it('says the data a video or set uses before it plays', () => {
    expect(dataEstimateMb(60, '360p')).toBe(3.8);
    expect(dataEstimateMb(60, 'listen')).toBe(0.4);
    expect(setEstimateMb(Array(20).fill(30), '360p')).toBe(38);
  });

  it('checks lengths per format, with suggested lengths only as tips', () => {
    expect(lengthProblem('glints', 3)).toEqual({ reason: 'too-short', limit: 5 });
    expect(lengthProblem('glints', 200)).toEqual({ reason: 'too-long', limit: 180 });
    expect(lengthProblem('glints', 179.9)).toBeNull();
    expect(lengthProblem('yarns', 69.9)).toBeNull();
    expect(formatsFor(45)).toEqual(['glints', 'yarns', 'lessons']);
    expect(formatsFor(120)).toEqual(['glints', 'yarns', 'lessons']);
    expect(formatsFor(400)).toEqual(['sagas', 'lessons']);
    expect(formatsFor(3000)).toEqual(['sagas']);
    expect(formatsFor(4000)).toEqual([]);
  });

  it('keeps downloads inside the app without the mark, counts private and from 5, and history 90 days', () => {
    expect(video.downloads).toMatchObject({ insideAppOnly: true, encrypted: true, orbitMark: false, wifiOnlyByDefault: true, expiresAfterDaysUnopened: 30, removedWhenCreatorDeletesOrLimits: true });
    expect(video.keepUp).toMatchObject({ publicCount: false, publicList: false, privateTotalFrom: 5 });
    expect(video.reactions.publicCount).toBe(false);
    expect(video.analytics).toMatchObject({ totalsFrom: 5, neverWhoWatched: true, neverRankedAgainstOthers: true });
    expect(video.history.days).toBe(90);
    expect(video.recommendations.neverWatchTimeAlone).toBe(true);
    expect(video.publishing.firstPublicReviewedByPerson).toBe(3);
    expect(video.visibility.default).toBeNull();
  });

  it('encodes H.264 only through an allowed licence (G10), changes no price and runs no ads at launch', () => {
    expect(licences.allowed.licences).toContain(video.encoding.encoder.licence);
    expect(video.encoding.encoder.name).toBe('OpenH264');
    expect(video.plans.priceChange).toBe(false);
    expect(video.plans.freeForEveryone).toEqual(expect.arrayContaining(['posting', 'reach', 'data-saver']));
    expect(video.ads.atLaunch).toBe(true);
    expect(video.ads.sponsored.never).toEqual(expect.arrayContaining(['lessons', 'lite', 'data-saver', 'personal-data']));
  });

  it('names every format in the names register and reserves its words as usernames', () => {
    for (const f of video.formats) {
      const n = names.names.find((x) => x.name === f.name);
      expect(n?.plainWord, f.name).toBe(f.plainWord);
      expect(reserved.reserved).toContain(f.name.toLowerCase());
      expect(reserved.reserved).toContain(f.id);
      expect(reserved.reserved).toContain(f.item.split(' ')[1]!.toLowerCase());
    }
    expect(video.line).not.toContain('person to person');
    expect(universal.rules.map((r) => r.id)).toContain('video');
  });
});

import { captionRows, captionTracksFor, cleanCaptions, cueAt, readingSeconds, toVtt, wordStarts } from '../src/video';

describe('captions', () => {
  const track = (lang: string, cues: { s: number; e: number; t: string }[], made: 'creator' | 'machine' = 'creator') => ({ lang, made, cues });
  it('accepts tidy captions and rounds times', () => {
    const r = cleanCaptions({ tracks: [track('en', [{ s: 0.04, e: 2.01, t: '  Hello   from Lagos ' }, { s: 2.5, e: 5, t: 'Market day' }])] }, 10);
    expect(r).toEqual({ ok: true, captions: { tracks: [{ lang: 'en', made: 'creator', cues: [{ s: 0, e: 2, t: 'Hello from Lagos' }, { s: 2.5, e: 5, t: 'Market day' }] }] } });
  });
  it('refuses overlaps, lines past the end, lines too short or long to read, and too many tracks', () => {
    expect(cleanCaptions({ tracks: [track('en', [{ s: 0, e: 3, t: 'a' }, { s: 2, e: 4, t: 'b' }])] }, 10)).toEqual({ ok: false, problem: 'overlap' });
    expect(cleanCaptions({ tracks: [track('en', [{ s: 8, e: 12, t: 'a' }])] }, 10)).toEqual({ ok: false, problem: 'past-end' });
    expect(cleanCaptions({ tracks: [track('en', [{ s: 0, e: 0.3, t: 'a' }])] }, 10)).toEqual({ ok: false, problem: 'timing' });
    expect(cleanCaptions({ tracks: [track('en', [{ s: 0, e: 9, t: 'a' }])] }, 10)).toEqual({ ok: false, problem: 'timing' });
    expect(cleanCaptions({ tracks: [track('en', [{ s: 0, e: 2, t: 'x'.repeat(video.captions.maxCueChars + 1) }])] }, 10)).toEqual({ ok: false, problem: 'too-long-line' });
    expect(cleanCaptions({ tracks: [track('en', [{ s: 0, e: 2, t: 'a' }]), track('en', [{ s: 0, e: 2, t: 'b' }])] }, 10)).toEqual({ ok: false, problem: 'language' });
    expect(cleanCaptions({ tracks: [track('en', [{ s: 0, e: 2, t: 'a' }]), track('fr', [{ s: 0, e: 2, t: 'b' }]), track('yo', [{ s: 0, e: 2, t: 'c' }])] }, 10)).toEqual({ ok: false, problem: 'too-many' });
    expect(cleanCaptions({ tracks: [] }, 10)).toEqual({ ok: false, problem: 'empty' });
    expect(cleanCaptions('nope', 10)).toEqual({ ok: false, problem: 'shape' });
  });
  it('shows the second line only in the viewer’s language and never repeats the first', () => {
    const c = { tracks: [track('yo', [{ s: 0, e: 2, t: 'Ẹ káàbọ̀' }]), track('en', [{ s: 0, e: 2, t: 'Welcome' }])] };
    expect(captionTracksFor(c, 'en').second?.lang).toBe('en');
    expect(captionTracksFor(c, 'yo').second).toBeNull();
    expect(captionTracksFor(c, 'fr').second).toBeNull();
    expect(cueAt(c.tracks[0], 1)?.t).toBe('Ẹ káàbọ̀');
    expect(cueAt(c.tracks[0], 2)).toBeNull();
  });
  it('gives a reading time within the limits and writes WebVTT', () => {
    expect(readingSeconds('Hi')).toBeGreaterThanOrEqual(video.captions.minCueSeconds);
    expect(readingSeconds('x'.repeat(500))).toBe(video.captions.maxCueSeconds);
    expect(toVtt(track('en', [{ s: 1.5, e: 3, t: 'A --> B' }]))).toBe('WEBVTT\n\n00:00:01.500 --> 00:00:03.000\nA → B\n');
  });
  it('keeps the key words a creator marks, in order, and refuses marks that do not fit the line', () => {
    const one = (k: unknown) => cleanCaptions({ tracks: [{ lang: 'en', made: 'creator', cues: [{ s: 0, e: 2, t: 'Market  day in Lagos', k }] }] }, 10);
    expect(one([3, 1])).toEqual({ ok: true, captions: { tracks: [{ lang: 'en', made: 'creator', cues: [{ s: 0, e: 2, t: 'Market day in Lagos', k: [1, 3] }] }] } });
    expect(one([])).toEqual({ ok: true, captions: { tracks: [{ lang: 'en', made: 'creator', cues: [{ s: 0, e: 2, t: 'Market day in Lagos' }] }] } });
    expect(one([4])).toEqual({ ok: false, problem: 'shape' });
    expect(one([1, 1])).toEqual({ ok: false, problem: 'shape' });
    expect(one([0.5])).toEqual({ ok: false, problem: 'shape' });
    expect(one('1')).toEqual({ ok: false, problem: 'shape' });
    expect(video.captions.keyWords).toBe(3);
    expect(one([0, 1, 2, 3])).toEqual({ ok: false, problem: 'shape' });
  });
  it('draws a line as at most two balanced rows, breaking after punctuation, word by word with the key words marked', () => {
    const rows = (t: string, k?: number[], max?: number) => captionRows(k ? { t, k } : { t }, max).map((r) => r.map((p) => p.t).join(''));
    expect(rows('Hello from Lagos')).toEqual(['Hello from Lagos']);
    const long = 'The bottom of the pot is everyone’s favourite part, look how good it is';
    const two = rows(long);
    expect(two).toHaveLength(2);
    expect(two.join(' ')).toBe(long);
    expect(two[0]).toBe('The bottom of the pot is everyone’s');
    expect(rows('Welcome to the market, look how good the food is today')).toEqual(['Welcome to the market,', 'look how good the food is today']);
    for (const r of two) expect([...r].length).toBeLessThanOrEqual(video.captions.maxLineChars);
    // Every line the register allows fits in two rows.
    const most = Array.from({ length: 21 }, () => 'abc').join(' ');
    expect([...most].length).toBeLessThanOrEqual(video.captions.maxCueChars);
    expect(rows(most)).toHaveLength(2);
    // Less room: more, still balanced, rows.
    expect(rows(long, undefined, 26)).toHaveLength(3);
    // No spaces: even rows of characters.
    expect(rows('今日はラゴスの市場の日です。みんなで美味しいものを食べに行きましょう。とても楽しいですよ。', undefined, 20)).toHaveLength(3);
    const marked = captionRows({ t: 'Market day in Lagos', k: [1, 3] });
    expect(marked).toEqual([[{ t: 'Market', key: false, i: 0 }, { t: ' day', key: true, i: 1 }, { t: ' in', key: false, i: 2 }, { t: ' Lagos', key: true, i: 3 }]]);
    // A word in the second row keeps its place in the line, and the row starts without a space.
    const second = captionRows({ t: long })[1]!;
    expect(second[0]!.t).toBe('favourite');
    expect(second[0]!.i).toBe(7);
    expect(captionRows({ t: '   ' })).toEqual([]);
  });

  it('times each word: the times speech recognition gave, or spread in order over the first part of the line', () => {
    const cue = { s: 2, e: 6, t: 'Welcome to the market today' };
    const at = wordStarts(cue);
    expect(at).toHaveLength(5);
    expect(at[0]).toBe(2);
    for (let i = 1; i < at.length; i++) expect(at[i]!).toBeGreaterThan(at[i - 1]!);
    // The last word is up with time to read the whole line.
    expect(at[4]!).toBeLessThanOrEqual(2 + 4 * video.captions.wordRevealShare);
    expect(wordStarts({ ...cue, w: [2, 2.4, 2.6, 2.7, 3.3] })).toEqual([2, 2.4, 2.6, 2.7, 3.3]);
    const ok = cleanCaptions({ tracks: [{ lang: 'en', made: 'machine', cues: [{ ...cue, w: [2, 2.41, 2.6, 2.7, 3.3] }] }] }, 10);
    expect(ok.ok && ok.captions.tracks[0]!.cues[0]!.w).toEqual([2, 2.41, 2.6, 2.7, 3.3]);
    const bad = (w: unknown) => cleanCaptions({ tracks: [{ lang: 'en', made: 'machine', cues: [{ ...cue, w }] }] }, 10);
    expect(bad([2, 3])).toEqual({ ok: false, problem: 'shape' });
    expect(bad([2, 3, 2.5, 4, 5])).toEqual({ ok: false, problem: 'timing' });
    expect(bad([1, 2, 3, 4, 5])).toEqual({ ok: false, problem: 'timing' });
  });
  it('keeps captions on by default, made without outside services', () => {
    expect(video.sets.captionsOnByDefault).toBe(true);
    expect(video.captions.tracks).toBe(2);
    expect(video.captions.rule).toMatch(/Nothing is sent to an outside caption or translation service/);
  });
});

describe('YuhBits (owner, 2026-12-08)', () => {
  it('splits YuhGlints after 105 s into two and YuhYarns after 70 s into 60 s parts', () => {
    expect(bitsFor('glints', 100)).toBeNull();
    expect(bitsFor('glints', 150)).toEqual([{ start: 0, end: 90 }, { start: 90, end: 150 }]);
    expect(bitsFor('glints', 110)).toEqual([{ start: 0, end: 90 }, { start: 90, end: 110 }]);
    expect(bitsFor('glints', 100.2)).toBeNull();
    expect(bitsFor('yarns', 70)).toBeNull();
    expect(bitsFor('yarns', 150)?.map((b) => b.end)).toEqual([60, 120, 150]);
  });
});
