/** What is behind a person (registers/lenses.v1.json `backs`), in photos, videos, calls and lives. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { words, type WordKey } from '@yuhshi/i18n';
import { lenses } from '@yuhshi/registers/lenses';
import storage from '../../../registers/storage.v1.json';
import { blurAround, whole } from '../src/create/backdrop';
import { SIDE, toInput } from '../src/create/person';
import { isBack, rememberedPick, slowness } from '../src/calls/call-lens';

const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');

describe('what is behind a person', () => {
  it('has words for every background in every language', () => {
    for (const lang of ['en', 'ar'] as const) for (const id of ['title', 'none', 'soft', 'strong', ...lenses.backs.own, 'how', 'cant']) expect(words(lang).t(`lens.back.${id}` as WordKey), id).not.toMatch(/lens\.back/);
  });
  it('keeps the person whole, the room out, and the edge soft', () => {
    expect(whole(0)).toBe(0);
    expect(whole(lenses.backs.edge.from)).toBe(0);
    expect(whole(1)).toBe(1);
    expect(whole(0.5)).toBeGreaterThan(0);
    expect(whole(0.5)).toBeLessThan(1);
  });
  it('blurs what is round a person without their light in it', () => {
    // A white person in a black room: the blurred room stays black.
    const [w, h] = [24, 24];
    const rgba = new Uint8ClampedArray(w * h * 4).fill(0);
    const mask = new Float32Array(w * h);
    for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) {
      mask[y * w + x] = 1;
      rgba.fill(255, (y * w + x) * 4, (y * w + x) * 4 + 4);
    }
    const kept = blurAround(rgba, w, h, mask);
    const plain = blurAround(rgba, w, h, null);
    const beside = (12 * w + 6) * 4;
    expect(kept[beside]).toBeLessThan(6);
    expect(plain[beside]).toBeGreaterThan(40);
    expect(kept[beside + 3]).toBe(255);
  });
  it('gives the model red, green and blue from 0 to 1 at its own size', () => {
    expect(SIDE).toBe(256);
    expect([...toInput(new Uint8ClampedArray([255, 0, 51, 9]))]).toEqual([1, 0, expect.closeTo(0.2)]);
  });
  it('brings the model and its licence from YuhShi’s own address, and never sends or keeps a picture', () => {
    for (const f of ['person.onnx', 'LICENSE-Apache-2.0.txt', 'NOTICE.md']) expect(existsSync(join(__dirname, '../public/models', f)), f).toBe(true);
    expect(read('public/models/NOTICE.md')).toContain('# person.onnx');
    for (const f of ['public/person-finder.js', 'src/create/person.ts', 'src/create/backdrop.ts', 'src/calls/call-lens.ts']) expect(read(f), f).not.toMatch(/https?:\/\/|fetch\(|sendBeacon|XMLHttpRequest|api\.(post|upload|put)|toBlob|toDataURL|indexedDB|FaceDetector/);
  });
});

describe('lenses in calls and lives', () => {
  it('remembers only which background, on this device, and nothing it does not know', () => {
    expect(rememberedPick('strong')).toEqual({ id: 'none', back: 'strong' });
    expect(rememberedPick('hills')).toEqual({ id: 'none', back: 'hills' });
    for (const x of [null, '', 'office', '{"a":1}']) expect(rememberedPick(x)).toBeNull();
    expect(isBack('soft')).toBe(true);
    expect(storage.items.find((i) => i.name === 'yuh_call_back')?.kind).toBe('your_choice');
  });
  it('says a device is slow only when picture after picture is late', () => {
    const slow = slowness(100, 3);
    expect([200, 200, 50, 200, 200].map(slow)).toEqual([false, false, false, false, false]);
    expect(slow(200)).toBe(true);
    expect(slow(20)).toBe(false);
  });
  it('is in every call and live, and only the drawn picture is sent, shown and recorded', () => {
    for (const f of ['src/screens/Now.tsx', 'src/calls/GroupStage.tsx', 'src/calls/PubStage.tsx', 'src/calls/EventStage.tsx']) {
      const s = read(f);
      expect(s, f).toMatch(/const lens = useCallLens\(camLocal\);\s*const local = lens\.local;/);
      expect(s.match(/camLocal/g), f).toHaveLength(2);
      expect(s, f).toContain('<LensSheet');
      if (s.includes('useDropRecording(')) expect(s, f).toMatch(/stream: lens\.forRecording[\s\S]*const \{ recording \} = lens;/);
    }
  });
});
