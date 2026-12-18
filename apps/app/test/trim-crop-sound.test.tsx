/**
 * Trim, crop and sound (owner, 2026-12-09, open build list item 12): trim handles straight on the strip with the exact
 * time; crop by corners and pinch with Free, 9:16, 1:1, 4:5 and 16:9; Mute in one tap; added sound from YuhShi's
 * music library, the phone or your voice; one volume for every sound, 0% to 200% with 100% in the middle.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { en } from '@yuhshi/i18n';
import { create } from '@yuhshi/registers';
import { App } from '../src/App';
import {
  clampVolume,
  cropFor,
  cropPixels,
  croppedSize,
  cropZoom,
  dragFree,
  fitsVideo,
  setCropSize,
  isUntouched,
  mixSound,
  duckEnvelope,
  DUCK,
  FADE_IN_SECONDS,
  FADE_OUT_SECONDS,
  moveCrop,
  preciseClock,
  snapTime,
  stripWindow,
  trimStep,
  FRAME_SECONDS,
  setCropZoom,
  snapCrop,
  softLimit,
  startVideoEdit,
  trimTo,
  turnBy,
  turnedView,
  zoomCrop,
  type Crop,
} from '../src/create/video/timeline';
import { fakeApi, fakeDevice } from './fakes';

const V = create.editor.video;
const root = resolve(__dirname, '../../..');
const src = (p: string) => readFileSync(resolve(__dirname, '../src', p), 'utf8');
afterEach(cleanup);

const ratioOf = (c: Crop, W: number, H: number) => (c.w * W) / (c.h * H);
const insidePicture = (c: Crop) => c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 1 + 1e-6 && c.y + c.h <= 1 + 1e-6;

describe('trim', () => {
  it('moves an end to a tenth of a second and shows the exact time', () => {
    const e = startVideoEdit(12);
    const id = e.parts[0]!.id;
    const t = trimTo(e, id, 'start', 2.34, 12);
    expect(t.parts[0]!.start).toBeCloseTo(2.3, 5);
    expect(trimTo(t, id, 'end', 7.06, 12).parts[0]!.end).toBeCloseTo(7.1, 5);
    // Never past the other end, never outside the video.
    expect(trimTo(t, id, 'start', 20, 12).parts[0]!.start).toBeCloseTo(12 - V.minPartSeconds, 5);
    expect(trimTo(t, id, 'end', 40, 12).parts[0]!.end).toBe(12);
    expect(preciseClock(3.44)).toBe('0:03.4');
    expect(preciseClock(62)).toBe('1:02.0');
  });

  it('has no Start here, End here or part label any more, and handles that keys and screen readers can move', () => {
    const trim = src('create/video/Trim.tsx');
    expect(trim).not.toMatch(/trimStartHere|trimEndHere|videoEditor\.part'/);
    expect(trim).toMatch(/accessibilityRole="adjustable"/);
    expect(trim).toMatch(/PageUp/);
    expect(trim).toMatch(/testID="video-trim-line"/);
    expect(trim).toMatch(/testID="video-trim-time"/);
    expect(Object.keys(en)).not.toContain('videoEditor.trimStartHere');
  });
});

describe('crop', () => {
  const W = 1080;
  const H = 1920;
  it('offers Free, 9:16, 1:1, 4:5 and 16:9, each the largest centred crop of its shape', () => {
    expect(V.crop.shapes).toEqual(['free', '9:16', '1:1', '4:5', '16:9']);
    expect(cropFor('free', W, H)).toEqual({ shape: 'free', x: 0, y: 0, w: 1, h: 1 });
    for (const [shape, r] of [['9:16', 9 / 16], ['1:1', 1], ['4:5', 0.8], ['16:9', 16 / 9]] as const) {
      const c = cropFor(shape, W, H);
      expect(ratioOf(c, W, H)).toBeCloseTo(r, 2);
      expect(insidePicture(c)).toBe(true);
      expect(c.w === 1 || c.h === 1 || Math.abs(c.w - 1) < 1e-3 || Math.abs(c.h - 1) < 1e-3).toBe(true);
    }
  });

  it('crops free hand from any corner or side, to any shape, staying inside (owner, 2026-12-15)', () => {
    const sq = cropFor('1:1', W, H);
    // A picked shape is only where the frame starts: a corner drag follows the finger both ways and makes it Free.
    const corner = dragFree(sq, 'br', -0.1, -0.3);
    expect(corner.shape).toBe('free');
    expect(corner.x).toBeCloseTo(sq.x, 4);
    expect(corner.y).toBeCloseTo(sq.y, 4);
    expect(corner.w).toBeCloseTo(sq.w - 0.1, 4);
    expect(corner.h).toBeCloseTo(sq.h - 0.3, 4);
    // Each side moves only its own edge.
    const whole = cropFor('free', W, H);
    expect(dragFree(whole, 'top', 0.2, 0.25)).toEqual({ shape: 'free', x: 0, y: 0.25, w: 1, h: 0.75 });
    expect(dragFree(whole, 'left', 0.3, -0.4)).toEqual({ shape: 'free', x: 0.3, y: 0, w: 0.7, h: 1 });
    expect(dragFree(whole, 'right', -0.5, 0)).toMatchObject({ x: 0, w: 0.5 });
    expect(dragFree(whole, 'bottom', 0, -0.6)).toMatchObject({ y: 0, h: 0.4 });
    // Never out of the picture, never smaller than the smallest share, the far side staying put.
    const far = dragFree(whole, 'tl', -2, 5);
    expect(insidePicture(far)).toBe(true);
    expect(far.h).toBeCloseTo(V.crop.minShare, 4);
    expect(far.y + far.h).toBeCloseTo(1, 4);
    // Keyboard and TV: width and height by sliders, around the same centre.
    const sized = setCropSize(whole, 0.5, 0.6);
    expect(sized).toEqual({ shape: 'free', x: 0.25, y: 0.2, w: 0.5, h: 0.6 });
  });

  it('carries on with an earlier edit only when it fits the same recording (owner, 2026-12-15)', () => {
    const e = startVideoEdit(12);
    expect(fitsVideo(e, 12)).toBe(true);
    expect(fitsVideo(e, 8)).toBe(false); // a shorter recording: the parts no longer lie inside it
    expect(fitsVideo({ ...e, parts: [] }, 12)).toBe(false);
  });

  it('pinches and moves within the picture, never smaller than the smallest share', () => {
    const c = cropFor('4:5', W, H);
    const tight = zoomCrop(c, 50, W, H);
    expect(Math.min(tight.w, tight.h)).toBeGreaterThanOrEqual(V.crop.minShare - 1e-6);
    expect(ratioOf(tight, W, H)).toBeCloseTo(0.8, 2);
    const moved = moveCrop(tight, 5, -5);
    expect(insidePicture(moved)).toBe(true);
    expect(moved.y).toBe(0);
    // The zoom slider (mouse, keyboard) matches the pinch.
    const z2 = setCropZoom(c, 2, W, H);
    expect(cropZoom(z2, W, H)).toBeCloseTo(2, 2);
    expect(croppedSize(W, H, z2).width).toBeCloseTo(W * z2.w, 3);
  });
});

describe('sound', () => {
  it('mixes each sound at its own volume, loops library tracks and never clips', () => {
    const own = [new Float32Array([0.2, 0.2, 0.2, 0.2])];
    const added = [new Float32Array([0.1, 0.3])];
    const once = mixSound(own, 2, added, 1, 4)!;
    expect(Array.from(once[0]!).map((v) => Math.round(v * 100) / 100)).toEqual([0.5, 0.7, 0.4, 0.4]);
    const looped = mixSound(null, 1, added, 1, 4, true)!;
    expect(Array.from(looped[0]!).map((v) => Math.round(v * 100) / 100)).toEqual([0.1, 0.3, 0.1, 0.3]);
    const loud = softLimit(new Float32Array([2, -3, 0.5]));
    expect(Math.max(...Array.from(loud).map(Math.abs))).toBeLessThanOrEqual(1);
    expect(loud[2]).toBe(0.5);
    expect(clampVolume(2.7)).toBe(2);
    expect(clampVolume(1.02)).toBeCloseTo(1, 6);
  });

  it('fades the added sound in and out, and lowers the video under a voice (ducking), as the register says', () => {
    const sr = 100;
    const ones = (n: number) => [new Float32Array(n).fill(0.5)];
    const faded = mixSound(null, 1, ones(400), 1, 400, false, { sampleRate: sr, fadeIn: true, fadeOut: true })![0]!;
    expect(faded[0]).toBe(0);
    expect(faded[50]).toBeCloseTo(0.25, 2);
    expect(faded[200]).toBeCloseTo(0.5, 2);
    expect(faded[399]).toBeLessThan(0.01);
    // A voice speaking in the middle: the video's own sound dips to the duck level there and comes back after.
    const voice = new Float32Array(600);
    for (let i = 200; i < 400; i++) voice[i] = 0.3 * Math.sin(i);
    const env = duckEnvelope([voice], 600, sr);
    expect(env[100]).toBe(1);
    expect(env[350]).toBeCloseTo(DUCK.level, 2);
    expect(env[599]).toBeGreaterThan(0.9);
    expect(V.addedSound.fades).toMatchObject({ fadeInSeconds: FADE_IN_SECONDS, fadeOutSeconds: FADE_OUT_SECONDS });
    expect(V.addedSound.ducking).toMatchObject({ level: DUCK.level, threshold: DUCK.threshold, attackSeconds: DUCK.attackSeconds, releaseSeconds: DUCK.releaseSeconds });
  });

  it('counts a crop, a volume or an added sound as a change, so the video is made again', () => {
    const e = startVideoEdit(10);
    expect(isUntouched(e, 10)).toBe(true);
    expect(isUntouched({ ...e, crop: cropFor('1:1', 1080, 1920) }, 10)).toBe(false);
    expect(isUntouched({ ...e, volume: 1.5 }, 10)).toBe(false);
    expect(isUntouched({ ...e, added: { kind: 'library', id: 'golden-hour', name: 'golden-hour', seconds: 30, volume: 1 } }, 10)).toBe(false);
  });

  it("has every library track as YuhShi's own file, named in every language pack", () => {
    for (const t of V.library.tracks) {
      expect(existsSync(resolve(root, 'apps/app/public', `${V.library.web.slice(1)}${t.id}.m4a`))).toBe(true);
      expect(en[`videoEditor.track.${t.id}` as keyof typeof en]).toBeTruthy();
      expect(en[`videoEditor.mood.${t.mood}` as keyof typeof en]).toBeTruthy();
    }
    // Made by YuhShi's own script, never someone else's music; never the name of a filter.
    expect(readFileSync(resolve(root, 'scripts/create/music.py'), 'utf8')).toMatch(/owned by CruxOmni/);
    const filters = create.editor.filters as readonly string[];
    for (const t of V.library.tracks) expect(filters).not.toContain(t.id);
  });

  it('keeps Mute one tap and a volume slider for each sound, 0% to 200% with 100% in the middle', () => {
    expect(V.volume).toMatchObject({ min: 0, max: 2, centre: 1 });
    expect(V.toggles).toContain('mute');
    const sound = src('create/video/Sound.tsx');
    expect(sound).toMatch(/testID="video-volume-own"/);
    expect(sound).toMatch(/testID="video-volume-added"/);
    expect(sound.match(/centre=\{VOL\.centre\}/g)).toHaveLength(2);
    expect(sound).toMatch(/pickSoundFile\(acceptFor\('audioFile'\)\)/);
  });
});

describe('＋ camera Add sound', () => {
  it('opens the music library, and the chosen track names the Add sound pill', async () => {
    const api = fakeApi();
    api.signedIn = true;
    api.ageChecked = true;
    const device = fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
    render(<App platform={device} />);
    await screen.findByTestId('tab-bar');
    fireEvent.click(screen.getByTestId('tab-create'));
    await screen.findByTestId('create');
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' })));
    fireEvent.click(await screen.findByTestId('create-sound-open'));
    fireEvent.click(await screen.findByTestId('create-sound-golden-hour'));
    const pill = () => screen.getByTestId('create-sound-open');
    const named = () => `${pill().textContent} ${pill().getAttribute('aria-label')}`;
    await screen.findByTestId('create-sound-open');
    expect(named()).toContain('Golden Hour');
    // Chosen again: the sheet offers No added sound.
    fireEvent.click(screen.getByTestId('create-sound-open'));
    fireEvent.click(await screen.findByTestId('create-sound-none'));
    await screen.findByTestId('create-sound-open');
    expect(named()).toMatch(/Add sound/i);
  });
});

describe('crop polish (owner, 2026-12-15)', () => {
  const free = (x: number, y: number, w: number, h: number): Crop => ({ shape: 'free', x, y, w, h });

  it('a dragged edge clicks onto a third or the middle, and only when near', () => {
    const near = snapCrop(free(0.32, 0, 0.68, 1), 'left');
    expect(near.crop.x).toBeCloseTo(0.3333, 3);
    expect(near.crop.x + near.crop.w).toBeCloseTo(1, 3);
    expect(near.snapped).not.toBe('');
    const far = snapCrop(free(0.25, 0, 0.75, 1), 'left');
    expect(far.crop.x).toBe(0.25);
    expect(far.snapped).toBe('');
    expect(snapCrop(free(0, 0, 0.51, 1), 'right').crop.w).toBeCloseTo(0.5, 3);
  });

  it('a moved frame centres itself when near the middle', () => {
    const m = snapCrop(free(0.26, 0.1, 0.5, 0.5), 'move');
    expect(m.crop.x).toBeCloseTo(0.25, 3);
    expect(m.snapped).toContain('cx');
  });

  it('shows the saved size and warns below HD, never upscaling', () => {
    expect(cropPixels(1920, 1080, null)).toEqual({ width: 1920, height: 1080, belowHd: false });
    expect(cropPixels(1920, 1080, free(0, 0, 0.3, 0.3)).belowHd).toBe(true);
  });

  it('turns by quarter turns and flips, starting the crop again', () => {
    const info = { width: 1920, height: 1080, rotation: 0 } as Parameters<typeof turnedView>[0];
    let e = startVideoEdit(4);
    e = turnBy(e, 90);
    expect(turnedView(info, e)).toMatchObject({ width: 1080, height: 1920, rotation: 90 });
    e = turnBy(turnBy(e, -90), -90);
    expect(e.turn).toBe(270);
    expect(isUntouched(e, 4)).toBe(false);
    expect(isUntouched({ ...startVideoEdit(4), flip: true }, 4)).toBe(false);
    expect(turnedView(info, { ...startVideoEdit(4), flip: true }).flip).toBe(true);
  });
});

describe('trim polish (owner, 2026-12-15)', () => {
  it('zooms the strip around the playing line, kept inside the video', () => {
    expect(stripWindow(10, 1, 7)).toEqual({ from: 0, span: 10 });
    expect(stripWindow(10, 4, 5)).toEqual({ from: 3.75, span: 2.5 });
    expect(stripWindow(10, 4, 9.9).from).toBeCloseTo(7.5, 5);
    expect(stripWindow(10, 99, 5).span).toBeCloseTo(10 / create.editor.video.trim.zoomMax, 5);
  });

  it('moves in single frames once zoomed in, and shows hundredths', () => {
    expect(trimStep(1)).toBe(create.editor.video.trim.stepSeconds);
    expect(trimStep(4)).toBeCloseTo(1 / 30, 6);
    expect(FRAME_SECONDS).toBeCloseTo(1 / create.editor.video.output.fps, 6);
    expect(preciseClock(3.4333, 2)).toBe('0:03.43');
    expect(preciseClock(3.4333)).toBe('0:03.4');
    const e = startVideoEdit(10);
    const id = e.parts[0]!.id;
    expect(trimTo(e, id, 'start', 1 / 30, 10, FRAME_SECONDS).parts[0]!.start).toBeCloseTo(0.033, 3);
  });

  it('a handle clicks onto the nearest target in reach, and only then', () => {
    expect(snapTime(4.96, [5, 2], 0.1)).toEqual({ t: 5, caught: 5 });
    expect(snapTime(4.5, [5, 2], 0.1)).toEqual({ t: 4.5, caught: null });
  });
});
