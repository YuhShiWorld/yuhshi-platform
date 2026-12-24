/**
 * YuhHop's on-phone nudity check (registers/now.v1.json safety.onPhoneNudityCheck; launch condition 1, owner
 * 2026-12-09): the model's input, the two-in-a-row rule, the guard, and that the model and runtime are YuhShi's own files.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, render } from '@testing-library/react';
import { now as NOW } from '@yuhshi/registers/now';
import { flagged, NUDITY, toInput, useNudityGuard, type Checker } from '../src/calls/nudity-check';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the model and its input', () => {
  it('takes the middle 224 of a 256 picture, blue-green-red, each less its mean', () => {
    const rgba = new Uint8ClampedArray(256 * 256 * 4);
    // The pixel at (16, 16) is the first of the crop; (17, 16) the second.
    const at = (x: number, y: number) => (y * 256 + x) * 4;
    rgba.set([200, 150, 100, 255], at(16, 16));
    rgba.set([10, 20, 30, 255], at(17, 16));
    const out = toInput(rgba);
    expect(out.length).toBe(224 * 224 * 3);
    expect([...out.slice(0, 6)]).toEqual([100 - 104, 150 - 117, 200 - 123, 30 - 104, 20 - 117, 10 - 123]);
  });

  it('acts only on two high scores in a row', () => {
    expect(NUDITY.threshold).toBe(0.8);
    expect(flagged([0.9])).toBe(false);
    expect(flagged([0.9, 0.2, 0.95])).toBe(false);
    expect(flagged([0.1, 0.85, 0.9])).toBe(true);
  });

  it('ships with its licences and is loaded only from YuhShi\u2019s own address', () => {
    const pub = join(__dirname, '..', 'public');
    expect(statSync(join(pub, 'models', 'open-nsfw.onnx')).size).toBeGreaterThan(5_000_000);
    const notice = readFileSync(join(pub, 'models', 'NOTICE.md'), 'utf8');
    expect(notice).toContain('Copyright 2016, Yahoo Inc.');
    expect(notice).toContain('Copyright (c) 2021 Bosco Yung');
    const src = readFileSync(join(__dirname, '..', 'src', 'calls', 'nudity-check.ts'), 'utf8');
    expect(src).not.toMatch(/https?:\/\//);
    expect(src).toContain('/ort/ort.wasm.min.mjs');
    expect((NOW as unknown as { safety: { onPhoneNudityCheck: { kept: string } } }).safety.onPhoneNudityCheck.kept).toMatch(/^nothing/);
    // The runtime is copied from the installed package after every install, so it always matches it.
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
    expect(pkg.scripts.postinstall).toBe('node scripts/copy-ort.mjs');
    expect(existsSync(join(__dirname, '..', 'scripts', 'copy-ort.mjs'))).toBe(true);
  });
});

describe('the guard in a call', () => {
  function Probe(p: { active: boolean; checker: Checker | null; onFlag: () => void; seen: (s: string) => void }) {
    const s = useNudityGuard({ active: p.active, picture: () => ({}) as HTMLVideoElement, onFlag: p.onFlag, load: async () => p.checker });
    p.seen(s);
    return null;
  }

  it('says when a phone cannot run it', async () => {
    const seen: string[] = [];
    render(<Probe active checker={null} onFlag={() => undefined} seen={(s) => seen.push(s)} />);
    await act(async () => undefined);
    expect(seen.at(-1)).toBe('unavailable');
  });

  it('checks every couple of seconds and acts once on two high scores in a row', async () => {
    vi.useFakeTimers();
    const scores = [0.1, 0.95, 0.2, 0.9, 0.97, 0.99];
    const checker: Checker = { score: vi.fn(async () => scores.shift() ?? 0) };
    const onFlag = vi.fn();
    const seen: string[] = [];
    render(<Probe active checker={checker} onFlag={onFlag} seen={(s) => seen.push(s)} />);
    await act(async () => undefined);
    expect(seen.at(-1)).toBe('on');
    for (let i = 0; i < 7; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(NUDITY.everyMs)));
    expect(onFlag).toHaveBeenCalledTimes(1);
    // It stops at the fifth score: 0.9 then 0.97.
    expect(checker.score).toHaveBeenCalledTimes(5);
  });

  it('does nothing while not active (a YuhGo, or ringing)', async () => {
    vi.useFakeTimers();
    const checker: Checker = { score: vi.fn(async () => 0.99) };
    const onFlag = vi.fn();
    render(<Probe active={false} checker={checker} onFlag={onFlag} seen={() => undefined} />);
    for (let i = 0; i < 4; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(NUDITY.everyMs)));
    expect(checker.score).not.toHaveBeenCalled();
  });
});
