/** YuhDuet in the app (registers/duets.v1.json): both people the same size, the camera asked for through the one door, and honest where it can't record. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canDuet } from '../src/duet-record';
import { onDuet, openDuet } from '../src/duet-bus';
import { mayAllowDuets } from '../src/components/DuetParts';

const read = (f: string) => readFileSync(join(__dirname, '../src', f), 'utf8');

describe('YuhDuet', () => {
  it('opens from anywhere, and only while its recorder is there', () => {
    const got: string[] = [];
    openDuet('vid_0');
    const off = onDuet((id) => got.push(id));
    openDuet('vid_1');
    off();
    openDuet('vid_2');
    expect(got).toEqual(['vid_1']);
  });
  it('asks for the camera only through permissions.ts and lets go of it', () => {
    const host = read('components/DuetRecorder.tsx');
    expect(host).toContain("openMedia('film'");
    expect(host).toContain('getTracks().forEach((t) => t.stop())');
    expect(host).not.toContain('getUserMedia');
  });
  it('sizes both pictures from the one frame, on the screen and in the recording', () => {
    for (const f of ['components/DuetRecorder.tsx', 'duet-record.ts']) expect(read(f)).toContain('duetFrame(');
  });
  it('goes on through YuhEdit and YuhStudio like every video', () => {
    const host = read('components/DuetRecorder.tsx');
    expect(host.indexOf('editVideo(')).toBeLessThan(host.indexOf('preparePost({'));
    expect(host).toContain('duetOf:');
  });
  it('is offered only for a YuhGlint that shows only its creator', () => {
    expect(mayAllowDuets({ format: 'glints' })).toBe(true);
    for (const v of [{ format: 'yarns' }, { format: 'sagas' }, { format: 'glints', source: { kind: 'yuhhop' } }, { format: 'glints', card: { words: 'a' } }]) expect(mayAllowDuets(v)).toBe(false);
  });
  it('says honestly when it can’t record here', () => {
    expect(canDuet()).toBe(false);
    expect(read('components/DuetRecorder.tsx')).toContain("w.t('duet.phones')");
  });
});
