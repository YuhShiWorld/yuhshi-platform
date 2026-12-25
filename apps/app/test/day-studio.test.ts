/**
 * YuhShi Day in YuhStudio (Master Blueprint L37, the Day's "studio" part): the Day frame and stickers, only on the Day,
 * never the passport stamp, drawn the same in the editor, the saved picture and the saved video.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ar, en } from '@yuhshi/i18n';
import { create } from '@yuhshi/registers';
import { yuhshiDay } from '@yuhshi/registers/yuhshi-day';
import { parts } from '@yuhshi/tokens';
import { dayFrameLayout, dayStickerBox, dayStickerShape, dayStickerWords, dayStickers, helloOf, isDaySticker, readDaySticker } from '../src/create/day-studio';

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('the Day stickers', () => {
  it('are the badge, the globe and every hello of the register, with the year in their code, and never the stamp', () => {
    const codes = dayStickers(2027);
    expect(codes).toHaveLength(2 + yuhshiDay.hello.length);
    expect(codes.slice(0, 2)).toEqual(['day:2027:badge', 'day:2027:globe']);
    expect(codes.every((c) => isDaySticker(c) && readDaySticker(c)?.year === 2027)).toBe(true);
    expect(codes.some((c) => c.includes('stamp'))).toBe(false);
    expect(isDaySticker('greetings-wave')).toBe(false);
    expect(readDaySticker('day:2027:<svg>')).toBeNull();
    expect(helloOf('hello-GH')?.words).toBe('Akwaaba');
  });

  it('keep their own shape: the globe square, the pills wide enough for every hello', () => {
    expect(dayStickerShape('day:2027:globe')).toBe(1);
    expect(dayStickerShape('day:2027:badge')).toBeGreaterThan(3);
    const jp = dayStickerBox('day:2027:hello-JP', 100);
    expect(jp.h).toBeCloseTo(60);
    expect(jp.w).toBeGreaterThan(jp.h * 2);
  });

  it('have words for screen readers, the hello read as written', () => {
    const t = (k: string, p?: Record<string, string>) => `${k}|${JSON.stringify(p ?? {})}`;
    expect(dayStickerWords('day:2027:badge', t as never)).toContain('2027');
    expect(dayStickerWords('day:2027:hello-JP', t as never)).toContain('こんにちは');
    for (const k of ['studio.day.button', 'studio.day.title', 'studio.day.about', 'studio.day.frame', 'studio.day.frameOn', 'studio.day.stickers', 'studio.day.badge', 'studio.day.globe', 'studio.day.hello'] as const) {
      expect((en as Record<string, string>)[k]).toBeTruthy();
      expect((ar as Record<string, string>)[k]).toBeTruthy();
    }
  });
});

describe('the Day frame', () => {
  it('sits outside the moving mark and its globe and words stay inside the picture', () => {
    const S = create.mark.signature;
    for (const [w, h] of [[720, 1280], [1280, 720], [1080, 1080], [360, 640]] as const) {
      const L = dayFrameLayout(w, h);
      expect(L.inset).toBeLessThan(Math.min(w * S.insetOfWidth, h * S.insetOfHeight));
      expect(L.box.x + L.box.w).toBeLessThanOrEqual(w);
      expect(L.globe).toBeLessThan(Math.min(w, h) / 4);
      expect(L.words).toBeGreaterThanOrEqual(9);
    }
    expect(parts.dayStudio.line).toBeLessThan(parts.dayStudio.inset);
  });

  it('is drawn in photos, in every video frame and in the preview, and counts as a change', () => {
    expect(src('src/create/render.ts')).toMatch(/if \(e\.dayFrame\) drawDayFrame\(ctx, outW, outH, e\.dayFrame\)/);
    expect(src('src/create/video/paint.ts')).toMatch(/if \(edit\.dayFrame\) drawDayFrame\(ctx, w, h, edit\.dayFrame\)/);
    expect(src('src/create/video/timeline.ts')).toMatch(/!e\.dayFrame/);
    expect(src('src/create/video/VideoEditor.tsx')).toMatch(/if \(fitted\.dayFrame\) await readyDayFrame\(fitted\.dayFrame\)/);
    expect(src('src/create/Preview.tsx')).toMatch(/if \(edit\.dayFrame\) await readyDayFrame\(edit\.dayFrame\)/);
  });

  it('is offered only on the Day, on the web, and not while staff paused the Day in YuhStudio', () => {
    const f = src('src/create/DayStudio.tsx');
    expect(f).toMatch(/useDayOn\(\)/);
    expect(f).toMatch(/paused\.includes\('studio'\)/);
    expect(f).toMatch(/if \(!on \|\| paused \|\| Platform\.OS !== 'web'\) return null/);
    expect(src('src/create/TextTools.tsx')).toMatch(/\{day \? <DayStudioButton/);
  });
});
