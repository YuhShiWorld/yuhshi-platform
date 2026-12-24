/**
 * Message signs in YuhTurns (registers/chat.v1.json signs): only your newest turn shows the bridge, read aloud in
 * words; their picture carries the spark while they write or add something (coral while recording); you tell them only
 * the kind, never the words, and nothing while offline.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const screen = readFileSync(join(__dirname, '..', 'src', 'screens', 'Yuhshi.tsx'), 'utf8');
const signs = readFileSync(join(__dirname, '..', 'src', 'turn-signs.ts'), 'utf8');

describe('message signs in YuhTurns', () => {
  it('shows the bridge only on your newest turn, with its words for screen readers', () => {
    expect(screen).toMatch(/i === newestMine \? \(/);
    expect(screen).toMatch(/accessibilityLabel=\{signWords\(w, turnNow\.sign \?\? t\.sign \?\? 'sent'\)\}/);
    expect(screen).toMatch(/<Bridge state=\{turnNow\.sign \?\? t\.sign \?\? 'sent'\} hue=\{hue\} \/>/);
    expect(screen).not.toContain("w.t('turns.notOpened'");
  });
  it('shows what they are doing round their picture, coral while recording a video', () => {
    expect(screen).toMatch(/<DoingNow words=\{doingWords\(w, turnNow\.doing, who\)\} hue=\{hue\} recording=\{turnNow\.doing === 'video'\}/);
  });
  it('tells only the kind of thing, and never a wrong one: the phone camera is "a photo or video", never recording', () => {
    expect(screen).toMatch(/p\.tell\(v\.trim\(\) \? 'writing' : null\)/);
    expect(screen).toMatch(/onLongPress=\{\(\) => \{ p\.tell\('photo'\); begin\(cameraStart\); \}\}/);
    expect(screen).not.toMatch(/tell\('video'\)/);
    expect(screen).toMatch(/onPress=\{\(\) => \{ p\.tell\('photo'\); begin\(mediaStart\); \}\}/);
    expect(screen).toMatch(/onSend=\{\(\) => \{ tell\(null\); void send\(next\); \}\}/);
    expect(signs).toMatch(/\{ doing: what \}/);
  });
  it('asks and tells nothing offline or behind another app', () => {
    expect(signs).toMatch(/snap\.connection !== 'offline'/);
    expect(signs).toMatch(/if \(!lookingNow\(\)\) return;/);
  });
});
