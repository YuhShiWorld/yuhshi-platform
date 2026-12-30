/** Create and Save (L27): the still Orbit Mark's size, place and colour on saved photos. */
import { describe, expect, it } from 'vitest';
import { insideLayout, luma, markLayout, markStyle, savedName } from '../src/save/mark';

describe('the YuhShi mark on saved photos (L27, L22; owner 2026-12-02)', () => {
  it('is the full logo, a quarter of the shorter side, never under 96 px wide, inside the safe zone', () => {
    expect(markLayout(1280, 960).logo.width).toBe(250);
    expect(markLayout(320, 427).logo.width).toBe(96);
    expect(markLayout(4000, 3000).logo.width).toBe(360);
    const L = markLayout(1280, 960);
    expect(L.logo.width / L.logo.height).toBeCloseTo(3.88, 1);
    expect(L.logo.x + L.logo.width).toBeLessThanOrEqual(1280 - 38);
    expect(L.text.y).toBeLessThanOrEqual(960 - 38 + 1);
  });
  it('sits at the reading end: right in English, left in Arabic, and moves to the chosen corner', () => {
    expect(markLayout(1000, 1000).text.align).toBe('right');
    expect(markLayout(1000, 1000, { rtl: true }).logo.x).toBe(40);
    expect(markLayout(1000, 1000, { corner: 'top-start' }).logo.y).toBe(40);
  });
  it('adds a faint full logo across the middle, so cropping the corner off never removes YuhShi', () => {
    const I = insideLayout(1200, 900);
    expect(I.logo.width).toBe(450);
    expect(I.logo.x + I.logo.width / 2).toBe(600);
    expect(Math.abs(I.logo.y + I.logo.height / 2 - 450)).toBeLessThanOrEqual(1);
    expect(I.opacity).toBeGreaterThan(0.08);
    expect(I.opacity).toBeLessThan(0.25);
    expect(insideLayout(200, 200).logo.width).toBeGreaterThanOrEqual(96 * 0.9);
  });
  it('uses the full logo for the background under it, unchanged, and names the file without any personal detail', () => {
    const light = markStyle(luma(250, 250, 250)).svg;
    const dark = markStyle(luma(10, 10, 20)).svg;
    expect(light).toContain('#5141D7');
    expect(dark).toContain('#8577FF');
    // Full logo: the wordmark's ink is there too (dark ink on light, white on dark), never the emblem alone.
    expect(light.length).toBeGreaterThan(dark.length * 0.5);
    expect(light).toMatch(/viewBox="0 0 1222/);
    expect(markStyle(1).svg).not.toContain('<title>');
    expect(savedName('photo', new Date('2026-12-02T10:20:30Z'))).toBe('yuhshi-photo-20261202102030.jpg');
  });
});

describe('the closing card (owner 2026-12-02)', () => {
  it('plays the YuhShi audio logo, and takes the logo apart only into its official drawings', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    // The owner's audio logo, prepared for the closing card (registers/create.v1.json mark.endCard.sound).
    expect(readFileSync(join(__dirname, '..', 'public', 'sounds', 'closing.m4a')).length).toBeGreaterThan(10_000);
    const { logoParts } = await import('../src/save/mark');
    const p = logoParts();
    expect(p.wings.map((x) => x.match(/fill="(#[0-9A-F]+)"/)![1])).toEqual(['#8577FF', '#F5B942', '#20C6B2']);
    expect(p.head).toContain('#FF705E');
    expect(p.dot).toContain('<circle');
    expect(p.viewBox.width).toBeCloseTo(1222.07, 1);
  });
});

describe('the Sequential Signature keeps a long @username whole (owner\'s saved video, 2026-12-22)', () => {
  it('sizes the block by its widest line and leaves room inside the insets at every place', async () => {
    const { create } = await import('@yuhshi/registers');
    const S = create.mark.signature;
    expect(S.maxBlockShare + 2 * S.insetOfWidth).toBeLessThanOrEqual(1);
    const { readFileSync } = await import('node:fs');
    const paint = readFileSync(`${__dirname}/../src/create/video/paint.ts`, 'utf8');
    expect(paint).toContain('width: Math.max(lw + liteRoom, nameWidth, paidWidth)');
  });
});

describe('an end screen for every kind of video, and YuhShi Lite\'s (owner, 2026-12-22)', () => {
  it('every posted format and every call a video can be cut from has its kind, named by its Yuh name', async () => {
    const { create } = await import('@yuhshi/registers');
    const { video } = await import('@yuhshi/registers/video');
    const K = create.mark.endCard.kinds;
    for (const f of video.formats) expect(K[f.id as keyof typeof K], f.id).toBeTruthy();
    for (const k of ['yuhhop', 'yuhpub', 'yuhgo', 'g-yuhgo', 'turn', 'comment', 'bit'] as const) expect(K[k].name).toMatch(/^(G-)?Yuh/);
    // Countries only as flags: a bridge joins exactly two people; more are a plain row.
    expect([K.turn.flags, K.yuhhop.flags, K.yuhgo.flags]).toEqual(['bridge', 'bridge', 'bridge']);
    expect([K['g-yuhgo'].flags, K.yuhpub.flags]).toEqual(['row', 'row']);
    expect(K.glints.flags).toBe('none');
  });

  it('the kind line and the flags follow the kind; Lite is said on the logo and never moves', async () => {
    const { endFlags, endKindLine } = await import('../src/create/video/paint');
    const { create } = await import('@yuhshi/registers');
    expect(endKindLine('glints', false)).toBe('YuhGlint');
    // Lite is said on the logo (a small Lite tag beside the wordmark), never in the kind line.
    expect(endKindLine('yuhhop', true)).toBe('YuhHop');
    expect(create.mark.endCard.lite.word.text).toBe('Lite');
    // Owner approved (2026-12-23): at the wordmark's foot, bottom edge on the baseline.
    expect(create.mark.endCard.lite.word.place).toBe('subscript');
    // The Lite tag has no background, only its border (owner, 2026-12-23).
    expect(create.mark.endCard.lite.word.tagFill).toBe('none');
    // Aligned with the wordmark: top edge to the letters' top, or bottom edge to their baseline.
    expect(create.mark.endCard.lite.word.wordTop).toBeLessThan(create.mark.endCard.lite.word.wordBottom);
    // One Lite tag everywhere (owner approved, 2026-12-23): the app's tag (`parts.liteTag`) and the saved video's are the same.
    const { parts } = await import('@yuhshi/tokens');
    const W = create.mark.endCard.lite.word;
    expect([parts.liteTag.text, parts.liteTag.word, parts.liteTag.gap, parts.liteTag.wordBottom, parts.liteTag.wordTop, parts.liteTag.height, parts.liteTag.padX, parts.liteTag.corner, parts.liteTag.line, parts.liteTag.fill])
      .toEqual([W.text, W.sizeOfLogoHeight, W.gapOfLogoHeight, W.wordBottom, W.wordTop, W.tagHeight, W.tagPadX, W.tagCorner, W.tagLine, W.tagFill]);
    expect(W.markGrow).toBeGreaterThanOrEqual(1);
    expect(endKindLine(undefined, false)).toBeNull();
    expect(endFlags('glints', ['NG', 'BR'])).toBeNull();
    expect(endFlags('turn', ['ng', 'br'])).toEqual({ how: 'bridge', codes: ['NG', 'BR'] });
    expect(endFlags('g-yuhgo', ['NG', 'BR', 'PH', 'NG'])).toEqual({ how: 'row', codes: ['NG', 'BR', 'PH'] });
    expect(endFlags('yuhgo', ['NG'])).toBeNull();
    // A video saved with no kind keeps what was approved on 2026-12-03.
    expect(endFlags(undefined, ['NG', 'BR'])?.how).toBe('bridge');
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(`${__dirname}/../src/create/video/paint.ts`, 'utf8')).toContain('if (mark.lite && !mark.reduced) mark = { ...mark, reduced: true };');
  });
});

describe('the QR code at the end of a saved video (owner, 2026-12-30)', () => {
  it('stands under the lines on an upright video and beside them on a wide one, always inside the picture', async () => {
    const { scanLayout } = await import('../src/create/video/paint');
    const col = (short: number) => ({ width: short * 0.66, height: short * 0.45 });
    expect(scanLayout(720, 1280, col(720)).beside).toBe(false);
    expect(scanLayout(1280, 720, col(720)).beside).toBe(true);
    for (const [w, h] of [[720, 1280], [1280, 720], [1080, 1080], [1080, 1350], [1000, 800]] as const) {
      const L = scanLayout(w, h, col(Math.min(w, h)));
      expect(L.group.width * L.fit, `${w}x${h}`).toBeLessThanOrEqual(w * 0.921);
      expect(L.group.height * L.fit, `${w}x${h}`).toBeLessThanOrEqual(h * 0.921);
      // Each square of the code stays at least 3 pixels wide on a 720p copy, so a camera reads it.
      expect((L.size * L.fit) / 37, `${w}x${h}`).toBeGreaterThanOrEqual(3);
    }
  });
  it('is whole for the last second and a half, and only for an address everyone can open', async () => {
    const { create } = await import('@yuhshi/registers');
    const E = create.mark.endCard;
    expect(E.scan.from + 0.15).toBeLessThanOrEqual(E.seconds - 1.5);
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(`${__dirname}/../src/screens/Discover.tsx`, 'utf8')).toContain('v.link && v.linkOpen');
    // A YuhYarn is gone after a day, so its saved copy carries no code.
    expect(readFileSync(`${__dirname}/../src/screens/YarnPlayer.tsx`, 'utf8')).not.toContain('scanOf');
  });
  it('makes a code that has its three corners', async () => {
    const { qrCells } = await import('../src/qr');
    const { n, on } = qrCells('https://yuhshi.com/glint/7kq2mxt9');
    const dark = new Set(on.map(([x, y]) => `${x}.${y}`));
    for (const at of ['0.0', `${n - 1}.0`, `0.${n - 1}`]) expect(dark.has(at)).toBe(true);
  });
});
