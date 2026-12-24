/** Rule "yuhpub" (rule 48; registers/pub.v1.json): YuhPub is built now and works the moment the room server is on. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { create } from '@yuhshi/registers';
import { minutesUsed, planCanGoLive, pub } from '@yuhshi/registers/pub';

const src = (f: string) => readFileSync(join(__dirname, '..', 'src', f), 'utf8');

describe('rule "yuhpub"', () => {
  it('uses the audiences and default of the approved ＋ Create design', () => {
    expect([...pub.audiences]).toEqual([...create.camera.live.audiences]);
    expect(pub.defaultAudience).toBe(create.camera.live.defaultAudience);
  });
  it('counts minutes by people watching, at least one a minute, and only on Plus and above', () => {
    expect(minutesUsed(0)).toBe(1);
    expect(minutesUsed(20)).toBe(1);
    expect(minutesUsed(21)).toBe(2);
    expect(planCanGoLive('free')).toBe(false);
    expect(planCanGoLive('lite')).toBe(false);
    expect(planCanGoLive('plus')).toBe(true);
  });
  it('waits only for what truly cannot be built yet', () => {
    // Buying YuhAddon YuhPub Hours goes through the one checkout, so only the room server is left (M2, 2026-12-24).
    expect(pub.waitsFor.map((x) => x.split(':')[0])).toEqual(['roomServer']);
  });
  it('draws the stage from the pass-through parts and the one writing bar, and numbers only for the host', () => {
    const stage = src('calls/PubStage.tsx');
    for (const part of ['PassThroughBar', 'PassThroughPill', 'PassThroughTile', 'PassThroughTools', 'OnVideo', 'Composer', 'AppSheet', 'useLiveCaptions']) expect(stage).toContain(part);
    expect(stage).not.toMatch(/<(TextInput|ScrollView)\b/);
    // Counts come only from the host's view; nothing else in the stage writes a number of people.
    expect(stage).toMatch(/pub\?\.youAreHost && pub\.counts/);
    expect(stage.match(/pub\.watching/g)).toHaveLength(1);
    // Honest when the room server isn't on yet.
    expect(stage).toContain("w.t('pub.serverOff')");
  });
  it('Go live starts a real YuhPub; Keep ups and notices open it', () => {
    expect(src('create/camera/Create.tsx')).toMatch(/session\.api\.post<[^>]*>\('\/v1\/pub'/);
    expect(src('screens/KeepUps.tsx')).toContain("'/v1/pub/live'");
    expect(src('screens/Notifications.tsx')).toMatch(/pub-live[\s\S]*watchPub\(n\.link\.pubId\)/);
    expect(src('screens/Shell.tsx')).toContain('<PubHost />');
  });
  it("the host's replays: only theirs, every state said plainly, played with sound, matched sound named", () => {
    const r = src('screens/PubReplays.tsx');
    expect(r).toContain("'/v1/pub/replays'");
    for (const k of ['replays.recording', 'replays.checking', 'replays.failed', 'replays.removed', 'replays.sound', 'replays.keep', 'replays.deleteSure']) expect(r).toContain(k);
    expect(r).toContain('nativeControls');
    expect(r).toContain('p.muted = prefs.videoMuted === true');
    expect(r).not.toMatch(/muted = true/);
    expect(src('screens/Profile.tsx')).toContain("nav.open('profile.replays')");
  });
});
