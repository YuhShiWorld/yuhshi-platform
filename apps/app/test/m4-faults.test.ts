/**
 * Four faults M4 met (claude/sessions/m4-notes.md, 2026-12-24), each kept from coming back: a recorder never picks a
 * plain MP4 before WebM, YuhDrop's window steps aside for YuhEdit, the ＋ camera's Enhance reaches YuhEdit, and a
 * category's length limit under a minute is said in seconds.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ar, en } from '@yuhshi/i18n';
import { pictureType, recordType } from '../src/record-types';
import { recordTypes } from '../src/calls/drop-record';

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
const only = (...yes: string[]) => (t: string) => yes.includes(t);

describe('recording types', () => {
  it('takes H.264 where the browser names it, else WebM, and a plain MP4 only when nothing else is there', () => {
    // A browser without H.264 that still says yes to video/mp4 (it would fill it with VP9): WebM wins.
    expect(recordType(only('video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'))).toBe('video/webm;codecs=vp9,opus');
    expect(pictureType(only('video/mp4', 'video/webm;codecs=vp9'))).toBe('video/webm;codecs=vp9');
    expect(recordType(only('video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm'))).toBe('video/mp4;codecs=avc1.42E01E,mp4a.40.2');
    expect(recordType(only('video/mp4'))).toBe('video/mp4');
    expect(recordType(only())).toBeNull();
    expect(recordTypes(only('video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8'))).toEqual({ clear: 'video/webm;codecs=vp8,opus', cover: 'video/webm;codecs=vp8' });
  });

  it('is the one order for the ＋ camera and YuhDrop', () => {
    expect(src('src/create/camera/device.tsx')).toMatch(/recordType\(\)/);
    expect(src('src/create/camera/device.tsx')).not.toMatch(/const TYPES/);
    expect(src('src/calls/drop-record.ts')).toMatch(/recordType\(can\)/);
  });
});

describe('YuhEdit from other windows and the camera', () => {
  it('YuhDrop’s window steps aside while YuhEdit is open', () => {
    const f = src('src/components/Drops.tsx');
    expect(f).toMatch(/<Modal visible=\{!editing\}/);
    expect(f).toMatch(/setEditing\(true\);\s*const edited = await editVideo\(made\.blob\)\.finally\(\(\) => setEditing\(false\)\)/);
  });

  it('the ＋ camera’s Enhance opens YuhEdit with Enhance on', () => {
    expect(src('src/create/camera/Create.tsx')).toMatch(/\.\.\.\(enhance \? \{ enhance: true \} : \{\}\)/);
    expect(src('src/create/video/VideoEditor.tsx')).toMatch(/enhanceAsked = useRef\(preset\?\.enhance === true\)/);
  });
});

describe('length limits in YuhStudio', () => {
  it('says a limit under a minute in seconds, never “0 minutes”', () => {
    expect(src('src/screens/Discover.tsx')).toMatch(/why\.limit < 60 \|\| why\.limit % 60 !== 0/);
    for (const k of ['video.categoryTooShortSeconds', 'video.categoryTooLongSeconds'] as const) {
      expect((en as Record<string, string>)[k]).toContain('{seconds}');
      expect((ar as Record<string, string>)[k]).toContain('{seconds}');
    }
  });
});
