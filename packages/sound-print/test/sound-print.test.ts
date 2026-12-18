import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { create } from '@yuhshi/registers';
import { blocking } from '@yuhshi/registers/rights';
import { matchSections, matchSong, printBytes, printFrom, SAMPLE_RATE, soundPrint, type RegistrySong } from '../src/index';

/** A made-up tune: notes with overtones, chosen by a seeded random walk, so each seed is its own song. */
function tune(seed: number, seconds: number): Float32Array {
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const out = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  const noteLen = Math.round(0.3 * SAMPLE_RATE);
  for (let start = 0; start < out.length; start += noteLen) {
    const f = 220 * 2 ** (Math.floor(rand() * 24) / 12);
    const g = 220 * 2 ** (Math.floor(rand() * 24) / 12);
    for (let i = 0; i < noteLen && start + i < out.length; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, i / 200) * Math.exp(-t * 3);
      out[start + i] = 0.3 * env * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.4 * Math.sin(2 * Math.PI * g * t));
    }
  }
  return out;
}
const song = (id: string, samples: Float32Array, kind: RegistrySong['kind'] = 'registered'): RegistrySong => ({ id, title: id, artist: 'Test', kind, print: soundPrint(samples) });

describe('sound prints (copyright check)', () => {
  it('finds a part of a song inside a clip, at the right time, through noise and a change of volume', () => {
    const a = tune(7, 60);
    const clip = new Float32Array(30 * SAMPLE_RATE);
    // 10 s of something else, then 15 s of the song from its 20th second, then something else again.
    clip.set(tune(99, 10), 0);
    let s = 3;
    const noise = () => ((s = (s * 69069 + 1) % 4294967296) / 4294967296 - 0.5) * 0.05;
    for (let i = 0; i < 15 * SAMPLE_RATE; i++) clip[10 * SAMPLE_RATE + i] = a[20 * SAMPLE_RATE + i]! * 0.6 + noise();
    clip.set(tune(98, 5), 25 * SAMPLE_RATE);
    const found = matchSong(soundPrint(clip), song('song-a', a));
    expect(found).toHaveLength(1);
    expect(found[0]!.from).toBeGreaterThan(9.4);
    expect(found[0]!.from).toBeLessThan(10.6);
    expect(found[0]!.to).toBeGreaterThan(24.4);
    expect(found[0]!.to).toBeLessThan(25.6);
  });

  it('never matches a different song, and drops matches shorter than the minimum', () => {
    const clip = soundPrint(tune(5, 30));
    expect(matchSections(clip, [song('other', tune(6, 60)), song('third', tune(11, 60))])).toEqual([]);
    const a = tune(7, 60);
    expect(matchSong(soundPrint(a.subarray(0, 3 * SAMPLE_RATE)), song('song-a', a))).toEqual([]);
  });

  it('marks library songs as cleared, so they never block', () => {
    const a = tune(21, 40);
    const found = matchSections(soundPrint(a.subarray(0, 20 * SAMPLE_RATE)), [song('lib', a, 'library')]);
    expect(found).toHaveLength(1);
    expect(blocking(found)).toEqual([]);
  });

  it('keeps prints as bytes and reads them back the same', () => {
    const p = soundPrint(tune(3, 10));
    expect(printFrom(printBytes(p))).toEqual(p);
    expect(printFrom(printBytes(new Uint32Array(0)))).toHaveLength(0);
  });

  // With FFmpeg here (CI installs it), YuhShi's own library tracks are checked too: each one matches itself after
  // being re-encoded, and none matches another.
  const ffmpeg = process.env.YUHSHI_FFMPEG ?? 'ffmpeg';
  let has = false;
  try {
    execFileSync(ffmpeg, ['-version'], { stdio: 'ignore' });
    has = true;
  } catch {
    has = false;
  }
  it.runIf(has)('matches every library track to itself after re-encoding, and to no other track', () => {
    const dir = fileURLToPath(new URL('../../../apps/app/public/sounds/library', import.meta.url));
    const files = readdirSync(dir).filter((f) => f.endsWith('.m4a')).sort();
    const decode = (path: string, extra: string[] = []) => {
      const raw = execFileSync(ffmpeg, ['-v', 'error', '-i', path, ...extra, '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le', 'pipe:1'], { maxBuffer: 64 * 1024 * 1024 });
      return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
    };
    const songs = files.map((f) => song(f, decode(join(dir, f)), 'library'));
    for (const f of files) {
      // Quieter, low-passed and from its 5th second: what a phone recording of it might be.
      const clip = soundPrint(decode(join(dir, f), ['-ss', '5', '-af', 'volume=0.5,lowpass=f=6000']));
      const found = matchSections(clip, songs);
      expect(found.map((x) => x.song), f).toEqual([f]);
    }
  }, 120_000);
});

// YuhShi's own library tracks are in the registry as cleared songs (registers/rights-library.v1.json). Their prints are
// made here: WRITE_PRINTS=1 writes the file; otherwise every kept print must still match its track.
describe.runIf((() => {
  try {
    execFileSync(process.env.YUHSHI_FFMPEG ?? 'ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})())('library prints', () => {
  it('keeps a print for every library track, in step with the tracks', () => {
    const ffmpeg = process.env.YUHSHI_FFMPEG ?? 'ffmpeg';
    const dir = fileURLToPath(new URL('../../../apps/app/public/sounds/library', import.meta.url));
    const file = fileURLToPath(new URL('../../../registers/rights-library.v1.json', import.meta.url));
    const tracks = (create.editor.video.library.tracks as ReadonlyArray<{ id: string }>).map((t) => t.id);
    const made = tracks.map((id) => {
      const raw = execFileSync(ffmpeg, ['-v', 'error', '-i', join(dir, `${id}.m4a`), '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le', 'pipe:1'], { maxBuffer: 64 * 1024 * 1024 });
      return { id, print: soundPrint(new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)) };
    });
    if (process.env.WRITE_PRINTS === '1') {
      const out = {
        version: 1,
        rule: 'Prints of YuhShi\'s own music library (registers/create.v1.json editor.video.library), cleared for every use. Made by packages/sound-print/test (WRITE_PRINTS=1); never edited by hand.',
        songs: made.map((m) => ({ id: m.id, print: Buffer.from(printBytes(m.print)).toString('base64') })),
      };
      writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
    }
    const kept = JSON.parse(readFileSync(file, 'utf8')) as { songs: Array<{ id: string; print: string }> };
    expect(kept.songs.map((s) => s.id)).toEqual(tracks);
    for (const m of made) {
      const print = printFrom(new Uint8Array(Buffer.from(kept.songs.find((s) => s.id === m.id)!.print, 'base64')));
      const found = matchSong(m.print, { id: m.id, title: m.id, artist: 'YuhShi', kind: 'library', print });
      expect(found.length, m.id).toBeGreaterThan(0);
      expect(found.reduce((n, s) => n + s.to - s.from, 0), m.id).toBeGreaterThan(20);
    }
  }, 120_000);
});
