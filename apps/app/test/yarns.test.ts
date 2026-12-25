import { readFileSync } from 'node:fs';
import { yarnSpot } from '@yuhshi/ui';
import { holdZone } from '../src/hold-seek';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { video } from '@yuhshi/registers/video';
import { yarnFill, yarnRingColors } from '@yuhshi/ui';
import { fusion, neutral, brand, parts } from '@yuhshi/tokens';
import { firstUnwatched, onYarnRequest, openYarns, shortAgo, tapZone, textSeconds, yarnOrder, yarnQuery, yarnsAhead, yarnStep } from '../src/yarns';

const src = (...p: string[]) => readFileSync(join(import.meta.dirname, '..', 'src', ...p), 'utf8');
const y = (id: string, who: string, at: string, seen = false) => ({ id, creator: { userId: who }, postedAt: at, seen });

describe('the YuhYarn player (owner, 2026-12-23; rule "yarn-player")', () => {
  it('never opens a YuhYarn in the YuhGlint player: every opening goes to the YuhYarn player', () => {
    const discover = src('screens', 'Discover.tsx');
    expect(discover).not.toMatch(/load\('keep-up', \{ creator: [^}]*format: 'yarns'/);
    expect(discover).toContain("else if (r.kind === 'yarns') openYarns({ user: r.userId });");
    for (const f of [['screens', 'Home.tsx'], ['screens', 'KeepUps.tsx'], ['components', 'Mentions.tsx']]) {
      expect(src(...f)).toContain('openYarns({ from:');
      expect(src(...f)).not.toContain("requestWatch({ kind: 'yarns'");
    }
    expect(src('screens', 'Shell.tsx')).toContain('<YarnHost nav={nav} />');
    // Its own screen: no rail, no video line, no bottom bar.
    const player = src('screens', 'YarnPlayer.tsx');
    for (const part of ['<Progress', 'video-rail', '<TabBar', 'SimilarLine']) expect(player).not.toContain(part);
    expect(player).toContain('<YarnProgress');
  });

  it('orders people by time only: unwatched first, oldest to newest, then watched; each person oldest to newest', () => {
    const order = yarnOrder([y('a2', 'ana', '2026-12-23T10:00'), y('k1', 'kofi', '2026-12-23T09:00'), y('a1', 'ana', '2026-12-23T08:00', true), y('z1', 'zed', '2026-12-23T07:00', true), y('p1', 'pri', '2026-12-23T06:00', true)]);
    expect(order.map((p) => p.userId)).toEqual(['kofi', 'ana', 'pri', 'zed']);
    expect(order[1]!.items.map((v) => v.id)).toEqual(['a1', 'a2']);
    expect(order.map((p) => p.seen)).toEqual([false, false, true, true]);
  });

  it('starts a person at their first unwatched YuhYarn, and steps within and between people to the end', () => {
    const people = yarnOrder([y('a1', 'ana', '2026-12-23T08:00', true), y('a2', 'ana', '2026-12-23T10:00'), y('k1', 'kofi', '2026-12-23T11:00')]);
    expect(firstUnwatched(people[0]!.items)).toBe(1);
    expect(firstUnwatched([y('s', 'x', '', true)])).toBe(0);
    expect(yarnStep(people, { person: 0, at: 0 }, 1)).toEqual({ person: 0, at: 1 });
    expect(yarnStep(people, { person: 0, at: 1 }, 1)).toEqual({ person: 1, at: 0 });
    expect(yarnStep(people, { person: 1, at: 0 }, 1)).toBe('end');
    expect(yarnStep(people, { person: 1, at: 0 }, -1)).toEqual({ person: 0, at: 1 });
    expect(yarnStep(people, { person: 0, at: 0 }, -1)).toBe('start');
  });

  it('reads a tap by its side: the start 35% goes back, the rest goes on, mirrored in right to left', () => {
    expect(video.yarns.gestures.backShare).toBe(0.35);
    expect(tapZone(100, 360, false)).toBe('back');
    expect(tapZone(140, 360, false)).toBe('next');
    expect(tapZone(300, 360, true)).toBe('back');
    expect(tapZone(100, 360, true)).toBe('next');
  });

  it('keeps a text YuhYarn longer for long text, large text and slower-reading languages', () => {
    const short = textSeconds('Good morning', 'en');
    const long = textSeconds('word '.repeat(60), 'en');
    expect(short).toBe(video.yarns.timing.textSeconds.min);
    expect(long).toBeGreaterThan(short);
    expect(textSeconds('word '.repeat(30), 'en', 2)).toBeGreaterThan(textSeconds('word '.repeat(30), 'en', 1));
    expect(textSeconds('word '.repeat(30), 'ar')).toBeGreaterThan(textSeconds('word '.repeat(30), 'en'));
    expect(textSeconds('word '.repeat(500), 'en')).toBe(video.yarns.timing.textSeconds.max);
  });

  it('loads 2 ahead on Wi-Fi, 1 on mobile data and none with Data Saver or Lite', () => {
    expect(yarnsAhead({ metered: false, saver: false, lite: false })).toBe(2);
    expect(yarnsAhead({ metered: true, saver: false, lite: false })).toBe(1);
    expect(yarnsAhead({ metered: false, saver: true, lite: false })).toBe(0);
    expect(yarnsAhead({ metered: false, saver: false, lite: true })).toBe(0);
  });

  it('never moves on by itself while a screen reader is on, and offers Next as a button', () => {
    const player = src('screens', 'YarnPlayer.tsx');
    // When a video ends, when the controls circle closes on one that ended, and when a text card's time is up.
    expect(player.match(/if \(!reader\) step\(1, false, true\);/g)?.length).toBe(3);
    expect(player).toContain('testID="yarn-next"');
    expect(player).toContain("w.t('yarn.segmentSaid'");
  });

  it('shows no counts to others, keeps reactions private and saves by the same rules as videos, with the mark and closing', () => {
    const player = src('screens', 'YarnPlayer.tsx');
    // Only the creator's own private total, never a count for anyone else.
    expect(player).toMatch(/\{mine \? <Text[^\n]*yarn-watched/);
    expect(player).not.toMatch(/RailButton[^>]*count=/);
    expect(player).toContain("if (!item.saveable && !mine) return say(w.t('video.saveOffShort')");
    expect(player).toContain("kind: 'yarns' as EndKind");
    expect(player).toContain('mark: true');
    expect(video.yarns.saveToPhone.sameAs).toBe('saveToPhone');
  });

  it('opens the Live for someone who is live, and holds while a sheet is open or a finger holds', () => {
    const player = src('screens', 'YarnPlayer.tsx');
    expect(player).toContain('return watchPub(live[next.userId]!);');
    expect(src('screens', 'Discover.tsx')).toContain('if (p.live) watchPub(p.live);');
    expect(player).toContain('const waiting = sheet !== null || held || stopped || scrubbing || waitsForPlay || hiddenPicture || adBreak;');
    expect(video.yarns.gestures.holdMs).toBe(220);
  });

  it('draws the segments and rings from one set of values', () => {
    expect(yarnFill(0, 1, 0.4)).toBe(1);
    expect(yarnFill(1, 1, 0.4)).toBe(0.4);
    expect(yarnFill(2, 1, 0.4)).toBe(0);
    expect(yarnRingColors('new')).toEqual({ top: fusion.indigo, bottom: fusion.teal });
    expect(yarnRingColors('watched').top).toBe(neutral.borderGrey);
    expect(yarnRingColors('live').top).toBe(brand.pulse);
    expect(parts.yarn.segment).toBe(3);
    expect(parts.yarn.segmentGap).toBe(4);
  });

  it('asks the server for everyone, one person, one YuhYarn or a collection, and keeps a request until the player is there', () => {
    expect(yarnQuery({})).toBe('/v1/yarns');
    expect(yarnQuery({ user: 'usr_1' })).toBe('/v1/yarns?user=usr_1');
    expect(yarnQuery({ one: 'vid_1' })).toBe('/v1/yarns?one=vid_1');
    expect(yarnQuery({ collection: 'lst_1' })).toBe('/v1/yarns?collection=lst_1');
    openYarns({ user: 'usr_9' });
    const got: unknown[] = [];
    const off = onYarnRequest((r) => got.push(r));
    expect(got).toEqual([{ user: 'usr_9' }]);
    off();
  });

  it('says how long ago, short', () => {
    const now = new Date('2026-12-23T12:00:00Z');
    expect(shortAgo('2026-12-23T10:00:00Z', now)).toBe('2h');
    expect(shortAgo('2026-12-23T11:40:00Z', now)).toBe('20m');
    expect(shortAgo(null, now)).toBe('');
  });
});

describe('YuhYarns ready offline (registers/video.v1.json yarns.offline)', () => {
  it('keeps them only on Wi-Fi, never with Data Saver or YuhShi Lite, removes them when they expire, and plays them with no connection', () => {
    const job = src('later-offline.ts');
    expect(job).toContain('if (o.lite || o.saver || o.platform.meteredData()) return 0;');
    expect(job).toContain("if (d.expiresAt && Date.parse(d.expiresAt) <= now) await removeDownload(d.id);");
    expect(job).toContain("from: 'yarns'");
    expect(video.yarns.offline.onlyOn).toBe('wifi');
    const player = src('screens', 'YarnPlayer.tsx');
    expect(player).toContain('await offlineYarns<Yarn>(me)');
    expect(player).toContain('localUri={offline ? local!.uri : undefined}');
    // They are not downloads you chose: your Downloads list never shows them, but they count towards the space.
    const downloads = src('downloads.ts');
    expect(downloads).toContain("which: 'chosen' | 'yarns' | 'all' = 'chosen'");
    expect(downloads).toContain("listDownloads(ownerId, 'all')).reduce");
  });
  it('asks for a place and a reply choice when posting a YuhYarn, and offers Pause in Keep up settings', () => {
    const post = src('screens', 'Discover.tsx');
    expect(post).toContain('testID="post-yarn-place"');
    expect(post).toContain('testID="post-yarn-reply"');
    expect(post).toContain("...(format === 'yarns' ? yarnExtra() : {})");
    expect(src('components', 'KeepUp.tsx')).toContain('testID="keepup-yarn-pause"');
    // A YuhYarn in any set (a list, a notice, one video) still opens in the YuhYarn player.
    expect(post).toContain('openYarns({ one: yarnHere });');
  });

  it('keeps its player, so the spark follows the YuhYarn and a hold really pauses (owner, 2026-12-23: "the progress knob not moving")', () => {
    const player = readFileSync(join(__dirname, '..', 'src', 'screens', 'YarnPlayer.tsx'), 'utf8');
    // The player hands itself over by its own effect; the screen never clears it afterwards.
    expect(player).not.toContain('setHandle(null)');
    expect(player).toMatch(/onHandle=\{setHandle\}/);
  });

  it('seeks by a tap or a drag along the segments, to that YuhYarn and that moment (YuhShi\'s own)', () => {
    const player = readFileSync(join(__dirname, '..', 'src', 'screens', 'YarnPlayer.tsx'), 'utf8');
    expect(player.match(/onSeek=\{seek\} onNudge=\{nudge\} onScrub=\{setScrubbing\}/g)?.length).toBe(2);
    expect(yarnSpot(0, 328, 2)).toEqual({ k: 0, share: 0 });
    expect(yarnSpot(81, 328, 2).k).toBe(0);
    expect(yarnSpot(81, 328, 2).share).toBeCloseTo(0.5, 1);
    expect(yarnSpot(328, 328, 2)).toEqual({ k: 1, share: 1 });
    expect(yarnSpot(-20, 328, 2)).toEqual({ k: 0, share: 0 });
    expect(video.yarns.seek.nudgeSeconds).toBe(5);
  });

  it('uses the play screen\'s own holds and the one playhead of every player', () => {
    const player = readFileSync(join(__dirname, '..', 'src', 'screens', 'YarnPlayer.tsx'), 'utf8');
    const stage = readFileSync(join(__dirname, '..', 'src', 'screens', 'Discover.tsx'), 'utf8');
    for (const f of [player, stage]) {
      expect(f).toContain("from '../hold-seek'");
      expect(f).toContain('startHoldSeek(');
      expect(f).toContain('holdZone(');
    }
    expect(holdZone(0.1)).toBe('rw');
    expect(holdZone(0.5)).toBe('circle');
    expect(holdZone(0.9)).toBe('ff');
    // No player draws its own knob or sets its own hold numbers.
    expect(stage).toContain('<ProgressSpark ');
    expect(stage).not.toMatch(/borderRadius: knob \/ 2/);
    expect(stage).not.toMatch(/playbackRate = 2\b|seekBy\(-0\.5\)/);
    expect(player).toContain('<ControlsCircle');
    expect(player).not.toContain('onLock=');
    expect(readFileSync(join(__dirname, '..', 'src', 'float-window.ts'), 'utf8')).toContain('sparkSvg(');
    expect(video.playback.playhead.what).toContain('Orbit spark');
  });

  it('has no public YuhComments: the bar is a private reply to the creator (owner approved, 2026-12-23)', () => {
    const player = readFileSync(join(__dirname, '..', 'src', 'screens', 'YarnPlayer.tsx'), 'utf8');
    expect(player).not.toMatch(/TalkSheet|CommentsSheet|yarn\.replyPrivately/);
    expect(player).toContain('<ReplyLayer');
    expect(player).toContain("w.t('yarnReply.to', { name: first })");
    // Only the creator gets "Replies and reactions" and Who can reply; nobody ever gets who watched.
    expect(player).toMatch(/\{mine \? <RailButton icon="lock"/);
    const replies = readFileSync(join(__dirname, '..', 'src', 'components', 'YarnReplies.tsx'), 'utf8');
    expect(replies).toContain('useCloseWithKeyboard(');
    expect(replies).not.toMatch(/watchedBy|\.watched\b/);
  });
});
