/**
 * YuhShi's own camera in a writing bar (owner, 2026-12-24): holding the camera icon in YuhComments, YuhChat, YuhYarn
 * replies and YuhTurns opens it; a tap takes a photo, a hold records a video up to the clip's length, and with a mouse,
 * keyboard or TV, Photo and Record are tiles. "Recording" is told only while it really records; the phone's own camera
 * stays one tap away when YuhShi's can't open.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = (p: string) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');
const cam = src('create/camera/QuickCamera.tsx');
const media = src('components/TurnMedia.tsx');

describe("YuhShi's own camera in writing bars", () => {
  it('opens from the held camera icon in every writing bar, with the phone camera as the way out', () => {
    expect(media).toMatch(/if \(camera\) camera\.current = offline \? null : \(\) => setOwn\(true\);/);
    expect(media).toMatch(/onPhoneCamera=\{\(\) => void pick\('camera'\)\}/);
    expect(media).toMatch(/\(t\.type === 'video' \? video : photo\)\.current\?\.\(/);
    for (const bar of ['components/Comments.tsx', 'components/ChatBar.tsx', 'screens/Yuhshi.tsx']) expect(src(bar), bar).toMatch(/<MediaButton start=\{mediaStart\} camera=\{cameraStart\}/);
  });
  it('tells recording only while it records, choosing while open, and nothing once closed', () => {
    expect(cam).toMatch(/onDoing\?\.\(open \? \(recording \? 'video' : 'photo'\) : null\);/);
    expect(src('components/ChatBar.tsx')).toMatch(/onDoing=\{tell\}/);
    // Public YuhComments never tell what anyone is doing.
    expect(src('components/Comments.tsx')).not.toMatch(/onDoing=/);
  });
  it('takes a photo on a tap and records while held; tiles without touch', () => {
    expect(cam).toMatch(/onPress=\{\(\) => \(recording \? void finish\(\) : buttons \? begin\(\) : void photo\(\)\)\}/);
    expect(cam).toMatch(/onHoldStart=\{begin\}/);
    expect(cam).toMatch(/onHoldEnd=\{\(\) => void finish\(\)\}/);
    expect(cam).toMatch(/\{buttons \? <PassThroughTile icon="camera" label=\{w\.t\('quickCamera\.photo'\)\}/);
    expect(cam).toMatch(/if \(s >= CLIP_SECONDS\) void finish\(\);/);
  });
  it('uses the pass-through parts and the ＋ camera frame, and says when the camera is blocked', () => {
    expect(cam).toMatch(/<PassThroughScrims \/>/);
    expect(cam).toMatch(/<CameraFrame column=\{column\}>/);
    expect(cam).toMatch(/<CameraOff state=\{camera\.state\} onRetry=\{camera\.retry\} \/>/);
  });
  it('takes stills never mirrored, on the web and on phones', () => {
    expect(src('create/camera/device.tsx')).toMatch(/g\.drawImage\(v, 0, 0\);/);
    expect(src('create/camera/device.native.tsx')).toMatch(/takePictureAsync/);
  });
});
