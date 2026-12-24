import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RATING (owner, 2026-12-17, LOCKED) — rule "translated-text": anything YuhShi translates that a person wrote is shown
 * with the one shared `TranslatedText` line (through `TranslatedLine` in the app), never a screen's own "See original"
 * button; the line opens the shared rating sheet. Rule "keep-up-settings": "Keeping up" opens the one shared
 * `KeepUpSettings`, and stopping waits for Undo.
 */
const root = join(__dirname, '..', 'src');
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
}
const all = files(root).map((p) => ({ p, s: readFileSync(p, 'utf8') }));

describe('translated text (rule 39)', () => {
  it('no screen draws its own "See original" or translation line', () => {
    const own = all.filter(({ p, s }) => !p.endsWith('Translation.tsx') && /translation\.(seeOriginal|seeTranslation|from)'|comments\.seeOriginal'/.test(s));
    expect(own.map((x) => x.p)).toEqual([]);
  });
  it('every place that shows a translation uses TranslatedLine and the shared sheet', () => {
    const showing = all.filter(({ s }) => /\/translate`/.test(s));
    expect(showing.length).toBeGreaterThan(0);
    for (const { p, s } of showing) {
      expect(s, p).toMatch(/<TranslatedLine\b/);
      expect(s, p).toMatch(/<TranslationSheet\b/);
    }
  });
  it('the sheet rates and sets choices only through the outbox', () => {
    const sheet = all.find(({ p }) => p.endsWith('components/Translation.tsx'))!.s;
    expect(sheet).toMatch(/session\.queue\('translation\.rated'/);
    expect(sheet).toMatch(/session\.queue\('translation\.prefs_set'/);
    expect(sheet).toMatch(/<StarRating\b/);
    expect(sheet).toMatch(/<AppSheet\b/);
  });
});

describe('Keep up settings (rule 40)', () => {
  it('"Keeping up" opens the shared settings; nothing sends a stop without Undo', () => {
    const keep = all.find(({ p }) => p.endsWith('components/KeepUp.tsx'))!.s;
    expect(keep).toMatch(/<KeepUpSettings\b/);
    // Stopping from the video or the settings sheet is quiet (owner, 2026-12-22: "No noise"): no bar over the video;
    // only a list of people keeps Undo in the row's place.
    expect(keep).toMatch(/const quietStop = /);
    expect(keep.match(/undo\.offer\(/g)?.length).toBe(1);
    const direct = all.filter(({ p, s }) => !p.endsWith('components/KeepUp.tsx') && /'keep_up\.stopped'/.test(s));
    expect(direct.map((x) => x.p)).toEqual([]);
  });
  it('is light (owner, 2026-12-22): a one-line summary, groups that open in place, and Stop as a full-width danger button always on screen', () => {
    const keep = all.find(({ p }) => p.endsWith('components/KeepUp.tsx'))!.s;
    expect(keep).toMatch(/footer=\{value && view === 'details' \? <KeepUpStop /);
    const ui = readFileSync(join(import.meta.dirname, '..', '..', '..', 'packages', 'ui', 'src', 'components', 'KeepUpSettings.tsx'), 'utf8');
    expect(ui).toMatch(/variant="destructive"/);
    expect(ui).toMatch(/fullWidth/);
    expect(ui).toMatch(/testID=\{`\$\{testID\}-summary`\}/);
    // No two-row segmented controls under the title: each group is one line that opens in place.
    expect(ui).not.toMatch(/<Segmented\b/);
    expect(ui).toMatch(/<Choice flush layout="full" order=\{\{ fixed: 'scale' \}\}/);
    expect(ui).toMatch(/onChange\(v\); close\(\);/);
  });
  it('a new Keep up keeps its starting setting and says so once', () => {
    const keep = all.find(({ p }) => p.endsWith('components/KeepUp.tsx'))!.s;
    expect(keep).toMatch(/startSetting\(prefs\.keepUpStart\)/);
    // No card or line over the video after it (owner, 2026-12-22: "No noise"); since 2026-12-23 Keep up opens Alerts,
    // the short list, so the person chooses what to hear ("when you click Keep up, you should choose your alert options").
    expect(keep).not.toMatch(/FirstLine|keepUpSettings\.firstLine/);
    expect(keep.match(/openKeepUpSettings\(\{[^}]*fresh: true/g)?.length).toBe(2);
    expect(keep).toMatch(/<KeepUpAlerts[\s\S]{0,300}presetsFor\(open\.target\)[\s\S]{0,200}presetOf\(open\.target, value\)/);
    expect(keep).toMatch(/if \(a === 'choice'\) setView\('details'\);\s*else setOpen\(null\);/);
  });
});
