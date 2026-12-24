/** The floating player (owner, 2026-12-23; rules "floating-player" and "control-conflicts"; before, the mini player of rule 37). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { video } from '@yuhshi/registers/video';
import { parts } from '@yuhshi/tokens';
import { floatAside, floatClosed, floatLimits, floatShape, floatSize, floatSnap, floatSpot } from '@yuhshi/ui';
import { currentMini, floatsOver, setMini, stepMini, updateMini, type MiniItem } from '../src/mini-player';

const src = (f: string) => readFileSync(join(__dirname, '..', 'src', f), 'utf8');
const one = (id: string, aspect = 16 / 9): MiniItem => ({ id, copy: 'main', small: true, title: id, by: 'Kofi', aspect, seconds: 60 });
const phone = { width: 390, height: 800 };
const safe = { top: 60, bottom: 90 };

describe('the floating player', () => {
  it('keeps where the video got to, and plays its set on with previous and next until the set ends', () => {
    const items = [one('vid_1'), one('vid_2')];
    setMini({ ...items[0]!, at: 12, playing: true, items, index: 0, kind: 'video' });
    updateMini(47.5, false);
    expect(currentMini()).toMatchObject({ id: 'vid_1', at: 47.5, playing: false });
    expect(stepMini(-1)).toBe(false);
    expect(stepMini(1)).toBe(true);
    expect(currentMini()).toMatchObject({ id: 'vid_2', index: 1, at: 0, playing: true });
    // Sets still end: nothing plays on endlessly.
    expect(stepMini(1)).toBe(false);
    setMini(null);
    expect(currentMini()).toBeNull();
  });

  it('keeps the video\'s shape, with its own sizes for upright and wide videos, larger on tablets and computers', () => {
    expect(floatShape(9 / 16)).toBe('upright');
    expect(floatShape(16 / 9)).toBe('wide');
    expect(floatLimits('upright', phone)).toMatchObject({ min: 120, max: 270 });
    expect(floatLimits('wide', phone)).toMatchObject({ min: 200, max: 366 });
    expect(floatLimits('wide', { width: 1280, height: 800 }).max).toBe(549);
    expect(video.floating.sizes.upright).toEqual({ min: parts.floating.upright.min, max: parts.floating.upright.max });
    expect(video.floating.sizes.wide).toEqual({ min: parts.floating.wide.min, max: parts.floating.wide.max });
    const box = floatSize(240, 16 / 9, phone, safe);
    expect(box).toEqual({ width: 240, height: 135 });
    expect(floatSize(9999, 16 / 9, phone, safe).width).toBe(366);
    expect(floatSize(1, 9 / 16, phone, safe).width).toBe(120);
    // Very little room (a small phone at large text): never wider than the screen.
    expect(floatSize(366, 16 / 9, { width: 180, height: 400 }, safe).width).toBeLessThanOrEqual(180 - parts.floating.margin * 2);
  });

  it('snaps to the nearest side, clear of the edges and of the safe places, mirrored in right to left', () => {
    const box = { width: 240, height: 135 };
    const end = floatSpot({ side: 'end', down: 1 }, box, phone, safe, false);
    expect(end.left).toBe(390 - 12 - 240);
    // Clear of the bottom bar, the writing bar or the keyboard, whatever sits at the foot.
    expect(end.top + box.height).toBeLessThanOrEqual(800 - safe.bottom - 12);
    expect(floatSpot({ side: 'end', down: 0 }, box, phone, safe, false).top).toBe(safe.top + 12);
    expect(floatSpot({ side: 'end', down: 1 }, box, phone, safe, true).left).toBe(12);
    expect(floatSnap({ left: 10, top: 400 }, box, phone, safe, false).side).toBe('start');
    expect(floatSnap({ left: 200, top: 400 }, box, phone, safe, false).side).toBe('end');
    expect(floatSnap({ left: 200, top: 400 }, box, phone, safe, true).side).toBe('start');
    expect(floatSnap({ left: 200, top: -500 }, box, phone, safe, false).down).toBe(0);
    // A drag off its own side closes it; towards the middle only moves it.
    expect(floatClosed(130, 0, { side: 'end', down: 1 }, box, false)).toBe(true);
    expect(floatClosed(20, 0.5, { side: 'end', down: 1 }, box, false)).toBe(true);
    expect(floatClosed(-130, 0, { side: 'end', down: 1 }, box, false)).toBe(false);
    expect(floatClosed(10, 0, { side: 'end', down: 1 }, box, false)).toBe(false);
    // A taller keyboard moves it up by itself.
    expect(floatSpot({ side: 'end', down: 1 }, box, phone, { top: 60, bottom: 340 }, false).top).toBeLessThan(end.top);
  });

  it('opens only from its four entry points, and closes with one sound at a time', () => {
    const d = src('screens/Discover.tsx');
    expect(video.floating.entryPoints).toHaveLength(4);
    expect(d).toContain("else if (e.key === 'i' || e.key === 'I') floatNow();");
    expect(d).toContain('testID="video-small-player"');
    expect(d).toContain('onSmall={() => { setTools(null); floatNow(); }}');
    expect(d).toContain("document.addEventListener('visibilitychange', hidden);");
    expect(d).toContain('prefs.floatOnLeave === false');
    expect(d).toContain('testID="float-on-leave"');
    // A video starting in YuhVids closes the floating one: one sound at a time.
    expect(d).toMatch(/const m = currentMini\(\);\n\s*if \(m\) setMini\(null\);/);
    // A wide video still floats by itself on leaving its page; any other only when asked.
    expect(d).toContain('if (!asked && (!wideVideo || !handle.player.playing)) return false;');
  });

  it('never floats over sign-in, money, PIN or security screens, the camera or the editor', () => {
    for (const id of ['signin', 'signup', 'profile.wallet', 'settings.security', 'security.checkup', 'create', 'recover']) expect(floatsOver(id), id).toBe(false);
    for (const id of ['tab.home', 'tab.world', 'discover.market', 'notifications', 'tab.keepups', 'profile.yarns']) expect(floatsOver(id), id).toBe(true);
    expect(src('screens/Shell.tsx')).toContain('floatsOver(');
  });

  it('is light on data, remembers its size and place per shape, and answers the lock screen and headphones', () => {
    const f = src('components/Floating.tsx');
    expect(f).toContain("prefs.videoQuality === 'data-saver' || (kept?.width ?? F[shape].start) < F.smallBelow");
    expect(f).toContain('setPrefs({ floating: { ...(prefs.floating ?? {}), [shape]:');
    expect(f).toContain('new MediaMetadata(');
    for (const a of ["'play'", "'pause'", "'previoustrack'", "'nexttrack'"]) expect(f).toContain(`set(${a}`);
    expect(f).toContain("m.kind === 'yarns'");
    expect(parts.floating.buttonsMs).toBe(video.floating.buttonsSeconds * 1000);
    expect(parts.floating.margin).toBe(video.floating.snapMargin);
  });
});

/**
 * Rule "control-conflicts" (owner, 2026-12-23: "do not allow any controls conflict with already existing controls"):
 * no key means two things on the video screen, and the floating player adds no gesture to it.
 */
describe('calls and Live in the floating player', () => {
  const stages = ['screens/Now.tsx', 'calls/GroupStage.tsx', 'calls/PubStage.tsx', 'calls/EventStage.tsx'];
  it('lets every call and Live stage go to the one call window, from a Small player tile only', () => {
    for (const f of stages) {
      const s = src(f);
      expect(s, f).toContain('<CallWindow ');
      expect(s, f).toMatch(/<PassThroughTile icon="picture-in-picture" label=\{w\.t\('float\.small'\)\} onPress=\{\(\) => setFloated\(true\)\}/);
      // No tile shares its icon with the small player's (one icon, one meaning).
      expect(s.match(/<PassThroughTile[^>]*icon=\{?["'][^>]*picture-in-picture/g)?.length ?? 0, f).toBeLessThanOrEqual(1);
      // The stage stays mounted (its connection lives in its own hooks): the window is returned before the full screen.
      expect(s.indexOf('if (floated) {'), f).toBeGreaterThan(0);
      expect(s.indexOf('if (floated) {'), f).toBeLessThan(s.lastIndexOf('<Modal visible'));
    }
  });
  it('keeps Leave and the time on the window always, with Mute and who is speaking', () => {
    const s = src('calls/CallWindow.tsx');
    expect(s).toContain('<FloatingPlayer');
    // Leave and the time are outside the part that hides.
    const leave = s.indexOf("testID={`${testID}-leave`}");
    const hides = s.indexOf('{shown ? (');
    const hidesEnd = s.indexOf(') : null}', hides);
    expect(leave).toBeGreaterThan(hidesEnd);
    expect(s.indexOf("testID={`${testID}-time`}")).toBeLessThan(hides);
    expect(s).toContain("testID={`${testID}-mic`}");
    expect(s).toContain("testID={`${testID}-speaking`}");
    // A stray swipe never ends a call.
    expect(s).toContain('onClose={show}');
    expect(src('calls/GroupStage.tsx')).toMatch(/speaking=\{say\(talking\)\}/);
    // G-YuhGo on small screens and large text: Layout and Small player fold into More, so no row of tools is added.
    const g = src('calls/GroupStage.tsx');
    expect(g).toContain('testID="group-more"');
    expect(g).toMatch(/<Row icon="picture-in-picture" title=\{w\.t\('float\.small'\)\}[^\n]*setFloated\(true\)/);
  });
  it('holds the call at the app\'s level, so it outlives the screen it started on', () => {
    expect(src('screens/Now.tsx')).toContain('holdHop({ call,');
    expect(src('screens/Now.tsx')).not.toMatch(/\{call \? <CallStage/);
    expect(src('screens/Events.tsx')).toContain('<HeldRoom');
    expect(src('screens/Spaces.tsx')).toContain('<HeldRoom');
    const host = src('calls/Incoming.tsx');
    expect(host).toContain('onDone={endHeldHop}');
    expect(host).toContain('onDone={endHeldRoom}');
    expect(host).toContain('onDone={endHeldGroup}');
    // A G-YuhGo started in ＋ is handed to the app too, so it goes on once ＋ steps aside.
    expect(src('create/camera/Create.tsx')).toContain('holdGroup(');
    expect(src('create/camera/Create.tsx')).not.toContain('<GroupStage');
    expect(src('screens/Shell.tsx')).toContain('<IncomingCalls nav={nav} />');
    // A second call is never started over one that is on.
    expect(src('screens/Now.tsx')).toContain('testID="now-call-on"');
  });
  it('shows no picture over sign-in, money, PIN or security screens, and keeps clear of the bottom bar', () => {
    const s = src('calls/CallWindow.tsx');
    expect(s).toContain('useFloatPictureOk()');
    expect(s).toContain('useFloatFoot()');
    expect(src('screens/Shell.tsx')).toContain('setFloatPictureOk(pictureOk)');
    expect(video.floating.stillToBuild.join(' ')).not.toMatch(/calls and Live/i);
  });
});

describe('safe places', () => {
  it('moves a settled window aside for a marked control and leaves it alone otherwise', () => {
    const box = { width: 150, height: 267 };
    const place = { side: 'end' as const, down: 1 };
    const at = floatSpot(place, box, phone, safe, false);
    expect(floatAside(place, box, phone, safe, false, [])).toEqual(place);
    expect(floatAside(place, box, phone, safe, false, [{ left: 10, top: 100, width: 60, height: 44 }])).toEqual(place);
    // A Report button under it: the other side at the same height.
    const moved = floatAside(place, box, phone, safe, false, [{ left: at.left + 20, top: at.top + 20, width: 60, height: 44 }]);
    expect(moved).toEqual({ side: 'start', down: 1 });
    // A full-width writing bar under it: up, clear of the bar.
    const bar = { left: 0, top: at.top + box.height - 60, width: phone.width, height: 60 };
    const up = floatAside(place, box, phone, safe, false, [bar]);
    const upAt = floatSpot(up, box, phone, safe, false);
    expect(upAt.top + box.height).toBeLessThanOrEqual(bar.top);
    // Nowhere free: it stays where the person put it.
    expect(floatAside(place, box, phone, safe, false, [{ left: 0, top: 0, width: phone.width, height: phone.height }])).toEqual(place);
  });
  it('marks Send, Report, payment controls and the writing bar in the shared parts, by one list', () => {
    expect(parts.floating.clearIcons).toEqual(['report', 'send', 'wallet']);
    const ui = (f: string) => readFileSync(join(__dirname, '..', '..', '..', 'packages', 'ui', 'src', 'components', f), 'utf8');
    for (const f of ['Button.tsx', 'IconButton.tsx', 'Row.tsx', 'PassThrough.tsx', 'RailButton.tsx']) expect(ui(f), f).toContain('{...floatClearFor(');
    expect(ui('Composer.tsx')).toContain("floatClear: 'yes'");
  });
});

describe('control conflicts', () => {
  it('gives every key on the video screen one meaning', () => {
    const d = src('screens/Discover.tsx');
    const from = d.indexOf('const onKey = (e: KeyboardEvent) => {', d.indexOf('function Watch('));
    const handler = d.slice(from, d.indexOf("document.addEventListener('keydown', onKey);", from));
    const keys = [...handler.matchAll(/e\.key === '([^']+)'/g)].map((m) => m[1]!.toLowerCase());
    const meanings = new Map<string, number>();
    // Each branch of the handler lists the keys that share one meaning (m and M; + and =).
    for (const branch of handler.split(/\n\s*(?:else )?if \(|\n\s*else if \(/).slice(1)) {
      const inBranch = new Set([...branch.split(')')[0]!.matchAll(/e\.key === '([^']+)'/g)].map((m) => m[1]!.toLowerCase()));
      for (const k of inBranch) meanings.set(k, (meanings.get(k) ?? 0) + 1);
    }
    expect(keys).toContain('i');
    for (const [k, n] of meanings) expect(n, `the key ${k}`).toBe(1);
    // The keys that already had a meaning keep it.
    for (const k of [' ', 'arrowdown', 'arrowup', 'h', 'm']) expect(keys).toContain(k);
    expect(video.floating.keys).toEqual({ i: 'small player' });
  });
  it('adds no gesture to the video itself: the window\'s drag, handle and swipe belong to the window', () => {
    const ui = readFileSync(join(__dirname, '..', '..', '..', 'packages', 'ui', 'src', 'components', 'FloatingPlayer.tsx'), 'utf8');
    expect(ui.match(/PanResponder\.create/g)).toHaveLength(2);
    const d = src('screens/Discover.tsx');
    // The video's own gesture surface never calls the floating player.
    const surface = d.slice(d.indexOf('const responder = useMemo('), d.indexOf('// Phone browsers open their own long-press menu'));
    expect(surface).not.toContain('floatNow');
    expect(surface).not.toContain('setMini');
    expect(video.floating.noNewControls).toMatch(/no new gesture or key/);
  });
});
