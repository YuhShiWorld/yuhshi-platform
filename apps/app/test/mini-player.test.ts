/** The mini player (YouTube's, rule 37): a playing wide video goes on small when the person leaves the watch page. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { currentMini, setMini, updateMini } from '../src/mini-player';

const src = (f: string) => readFileSync(join(__dirname, '..', 'src', f), 'utf8');

describe('the mini player', () => {
  it('keeps where the video got to, so the watch page carries on from there', () => {
    setMini({ id: 'vid_1', copy: 'main', title: 'Lagos to Accra', by: 'Kofi', aspect: 16 / 9, at: 12, playing: true });
    updateMini(47.5, false);
    expect(currentMini()).toMatchObject({ id: 'vid_1', at: 47.5, playing: false });
    setMini(null);
    expect(currentMini()).toBeNull();
  });
  it('only a wide video goes small; upright YuhGlints and YuhYarns pause as before', () => {
    const d = src('screens/Discover.tsx');
    expect(d).toMatch(/const wideVideo = !item\.card && item\.aspect >= parts\.watchPage\.wideFrom/);
    expect(d).toMatch(/if \(!handle \|\| !wideVideo \|\| !handle\.player\.playing\) return;/);
  });
  it('sits right above the bottom bar on phones and floats at the bottom corner on wide screens', () => {
    const s = src('screens/Shell.tsx');
    expect(s).toMatch(/<TabBar tabs=\{TABS\}[^\n]*\n\s*\{\/\* The mini player sits right above the bottom bar[^\n]*\n\s*\{!wide && showMini \? miniPlayer : null\}/);
    expect(s).toMatch(/\{wide && showMini \? miniPlayer : null\}/);
  });
});
