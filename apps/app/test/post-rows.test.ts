/**
 * Minimal controls, step 2 (owner, 2026-12-09: "reorganize this over expanded menus ... in a minimal format while still
 * offering the same features"): YuhStudio's post screen keeps the video, its category and its words on the screen,
 * and puts every other choice in one row each that says what is chosen and opens its own sheet. Nothing is lost:
 * every control is still there, in its sheet, with the same test names.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const discover = readFileSync(join(__dirname, '..', 'src', 'screens', 'Discover.tsx'), 'utf8');
const post = discover.slice(discover.indexOf('export function PostVideo'), discover.indexOf('type Mine = Item'));

describe('the post screen in rows', () => {
  it('has one row for each group of choices, A–Z in the shared menu, each opening its own sheet', () => {
    expect(post).toMatch(/<MenuGroup testID="post-rows">/);
    for (const [row, sheet] of [
      ['post-row-thumbnail', 'thumbnail'],
      ['post-row-topic', 'topic'],
      ['post-row-who', 'who'],
      ['post-row-comments', 'comments'],
      ['post-row-captions', 'captions'],
      ['post-row-yarn', 'yarn'],
      ['post-row-saving', 'saving'],
    ]) {
      expect(post, row).toMatch(new RegExp(`onPress=\\{\\(\\) => setSheet\\('${sheet}'\\)\\} testID="${row}"`));
      expect(post, sheet).toMatch(new RegExp(`<AppSheet open=\\{sheet === '${sheet}'\\}`));
    }
  });
  it('keeps every control, so no feature is lost', () => {
    for (const id of ['post-choose', 'post-format', 'post-title', 'post-description', 'post-hashtag-notice', 'post-topic', 'post-hashtags', 'post-visibility', 'post-except', 'post-comments', 'post-hold', 'post-captions', 'post-thumbnail', 'post-yarn-place', 'post-yarn-reply', 'post-yarn-who', 'post-yarn-ask', 'post-saveable', 'post-signed', 'post-music', 'post-send']) {
      expect(post, id).toContain(`testID="${id}"`);
    }
  });
  it('still says Keep ups only on the screen itself, with Make public one tap away (owner, 2026-12-08)', () => {
    const rows = post.indexOf('testID="post-rows"');
    const note = post.indexOf('testID="post-default-note"');
    const firstSheet = post.indexOf('<AppSheet open={sheet ===');
    expect(note).toBeGreaterThan(rows);
    expect(note).toBeLessThan(firstSheet);
    expect(post.match(/testID="post-default-note"/g)).toHaveLength(1);
  });
  it('opens Who sees it when Post is tapped without a choice', () => {
    expect(post).toMatch(/setMissing\(true\);\s*return setSheet\('who'\);/);
  });
  it('opens a YuhYarn\'s who-can-reply and Ask sheets one at a time, never one over the other', () => {
    expect(post).toMatch(/setSheet\(null\); setYarnSheet\('who'\);/);
    expect(post).toMatch(/setSheet\(null\); setYarnSheet\('ask'\);/);
    // A sheet inside another goes with it: the two open beside the YuhYarn sheet, never inside it.
    const yarn = post.slice(post.indexOf('testID="post-yarn-sheet"'));
    expect(yarn.indexOf('</AppSheet>')).toBeLessThan(yarn.indexOf('testID="post-yarn-who-sheet"'));
  });
});
