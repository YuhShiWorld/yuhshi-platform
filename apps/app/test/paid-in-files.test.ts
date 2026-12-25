/**
 * Rule 92 inside the file (M5's ask): a video made for a business carries "Paid partnership with {business}" in every
 * saved or shared-out copy, with the moving mark and on the end screen, from every button that makes one.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { create } from '@yuhshi/registers';

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('the paid label inside saved and shared-out files', () => {
  it('has its values in the register, a step under the name in the mark and clear on the end screen', () => {
    const P = (create.mark as unknown as { paid: { ofName: number; endOfName: number; rule: string } }).paid;
    expect(P.ofName).toBeGreaterThanOrEqual(0.75);
    expect(P.ofName).toBeLessThan(1);
    expect(P.endOfName).toBeGreaterThanOrEqual(0.44);
    expect(P.rule).toMatch(/no setting leaves it out/);
  });

  it('is drawn with the moving mark for the whole video and on the end screen, never cut', () => {
    const paint = src('src/create/video/paint.ts');
    expect(paint.match(/const paid = mark\.paid\?\.trim\(\)/g)?.length).toBe(2);
    expect(paint).toMatch(/Math\.max\(lw \+ liteRoom, nameWidth, paidWidth\)/);
    expect(paint).toMatch(/create\.mark\.paid\.endOfName/);
  });

  it('goes into every file from saving, sharing out and posting straight to a platform', () => {
    expect(src('src/save/save-video.ts')).toMatch(/\.\.\.\(req\.paid \? \{ paid: req\.paid \} : \{\}\)/);
    expect(src('src/save/share-out.ts')).toMatch(/\.\.\.\(req\.paid \? \{ paid: req\.paid \} : \{\}\)/);
    const discover = src('src/screens/Discover.tsx');
    // Save (the player), Share out and Post (ShareOutSheet's two ways) all carry it.
    expect(discover.match(/paid: w\.t\('camp\.paidLabel', \{ brand: isolate\((item\.paidBy|paidBy)\) \}\)/g)?.length).toBe(3);
    expect(discover.match(/paidBy=\{(item|v)\.paidBy \?\? null\}/g)?.length).toBe(2);
    const yarns = src('src/screens/YarnPlayer.tsx');
    expect(yarns).toMatch(/paid: w\.t\('camp\.paidLabel'/);
    expect(yarns).toMatch(/paidBy=\{item\.paidBy \?\? null\}/);
  });
});
