/**
 * Tips from YuhAssist in a call (registers/calls.v1.json assistTips): a tip comes only from the captions on this
 * phone, never twice, never on a sensitive topic, at most `perCall` a call and `minSecondsApart` apart; it waits in the
 * Phrases sheet with YuhShi's spark on the tile, never over the pictures.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { words } from '@yuhshi/i18n';
import calls from '../../../registers/calls.v1.json';
import { heardLine, NO_TIP, type TipState } from '../src/calls/call-tips';

const w = words('en');
const t = (k: string) => w.t(k as never);
const T = calls.assistTips;
const feed = (s: TipState, lines: string[], at: number) => lines.reduce((acc, l) => heardLine(acc, l, at, t), s);

describe('tips from YuhAssist in a call', () => {
  it('gives a food tip once two food words were heard, and marks it unread', () => {
    const s = feed(NO_TIP, ['We cook rice on Sundays', 'my mother makes the best soup'], 1000);
    expect(s.tip).toBe('assist.tip.food.1');
    expect(s.unread).toBe(true);
  });
  it('gives nothing from small talk', () => {
    expect(feed(NO_TIP, ['hello', 'how are you', 'fine thanks'], 1000).tip).toBeNull();
  });
  it('waits the set time before the next tip, and never repeats one', () => {
    const food = ['We cook rice on Sundays', 'my mother makes the best soup'];
    let s = feed(NO_TIP, food, 1000);
    s = feed(s, ['we eat bread too', 'dinner is late'], 1000 + (T.minSecondsApart - 1) * 1000);
    expect(s.tip).toBe('assist.tip.food.1');
    s = feed(s, ['and breakfast is rice', 'the kitchen is small'], 1000 + T.minSecondsApart * 1000);
    expect(s.tip).toBe('assist.tip.food.2');
    expect(new Set(s.shown).size).toBe(s.shown.length);
  });
  it('stops after the most a call may have', () => {
    let s: TipState = { ...NO_TIP, shown: Array.from({ length: T.perCall }, (_, i) => `x${i}`) };
    s = feed(s, ['We cook rice on Sundays', 'my mother makes the best soup'], 1000);
    expect(s.tip).toBeNull();
  });
  it('the same line said twice counts once', () => {
    const s = feed(NO_TIP, ['rice', 'rice'], 1000);
    expect(s.heard).toEqual(['rice']);
  });
});

describe('where the tip shows', () => {
  const now = readFileSync(join(__dirname, '..', 'src', 'screens', 'Now.tsx'), 'utf8');
  it('only when tips and captions are on, in the Phrases sheet, with the spark on its tile and Turn tips off', () => {
    expect(now).toMatch(/useCallTip\(heard, assistTips\.on && captionsOn,/);
    const sheet = now.slice(now.indexOf('testID="now-phrases-sheet"'));
    expect(sheet.indexOf('testID="now-tip"')).toBeGreaterThan(0);
    expect(sheet).toContain('testID="now-tip-off"');
    expect(now).toMatch(/callTip\.unread \? <View pointerEvents="none"[^\n]*<NewSpark testID="now-tip-new"/);
    expect(now).toMatch(/onPress=\{\(\) => \{ callTip\.read\(\); setSheet\('phrases'\); \}\}/);
  });
  it('never sends or keeps what was heard', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'calls', 'call-tips.ts'), 'utf8');
    expect(src).not.toMatch(/fetch\(|localStorage|outbox|api\./);
  });
});
