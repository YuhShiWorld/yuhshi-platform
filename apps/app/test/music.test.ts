/**
 * Music from partners in Add sound (registers/music.v1.json): a partner's track is added like YuhShi's own, plays to its
 * own end, is fetched only through YuhShi's own links, keeps its key with the post, and is credited in the reader's
 * language wherever it shows.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ar, en } from '@yuhshi/i18n';
import { create } from '@yuhshi/registers';
import { music, partnerSources } from '@yuhshi/registers/music';

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('music from partners', () => {
  it('is one of the added sounds, and plays to its own end rather than looping', () => {
    expect(create.editor.video.addedSound.sources).toContain('partner');
    const sound = src('src/create/video/Sound.tsx');
    expect(sound).toMatch(/kind: 'partner', id: t\.key, name: t\.title, seconds: t\.seconds/);
    // Only YuhShi's own tracks loop (the preview and the saved mix).
    expect(sound).toMatch(/const loop = e\?\.added\?\.kind === 'library'/);
    expect(src('src/create/video/encode.ts')).toMatch(/e\.added\?\.kind === 'library', \{ sampleRate/);
  });

  it('asks only YuhShi’s server, never a partner’s address, and hears before it uses', () => {
    const sound = src('src/create/video/Sound.tsx');
    expect(sound).toMatch(/\/v1\/music\?page=/);
    expect(sound).toMatch(/\/v1\/music\/\$\{encodeURIComponent\(t\.key\)\}\/hear/);
    expect(sound).toMatch(/\/v1\/music\/\$\{encodeURIComponent\(t\.key\)\}\/use/);
    for (const host of [...music.sources.epidemic.hosts, ...music.sources.pixabay.hosts]) expect(sound).not.toContain(host);
    // hls.js is loaded only for a partner's stream, and only where the browser can't play HLS itself.
    expect(sound).toMatch(/canPlayType\('application\/vnd\.apple\.mpegurl'\)/);
    expect(sound).toMatch(/await import\('hls\.js'\)/);
  });

  it('keeps the track with the post, so its name stays with the video', () => {
    expect(src('src/create/video/VideoEditor.tsx')).toMatch(/music: true, musicTrack: fitted\.added\.track\.key/);
    expect(src('src/screens/Discover.tsx')).toMatch(/music: true, \.\.\.\(musicTrack \? \{ musicTrack \} : \{\}\)/);
    expect(src('src/create/camera/Create.tsx')).toMatch(/musicTrack = edited\.musicTrack/);
    expect(src('src/components/VideoDetails.tsx')).toMatch(/\/v1\/videos\/\$\{encodeURIComponent\(p\.videoId\)\}\/track/);
  });

  it('has its words in English and Arabic, with each partner credited by name', () => {
    for (const k of ['music.search', 'music.sources', 'music.moods', 'music.fromYuhShi', 'music.explicit', 'music.more', 'music.none', 'music.offline', 'music.couldntLoad', 'music.partnerNote', 'music.creditNote', 'music.inVideo'] as const) {
      expect((en as Record<string, string>)[k]).toBeTruthy();
      expect((ar as Record<string, string>)[k]).toBeTruthy();
    }
    for (const s of partnerSources) {
      expect((en as Record<string, string>)[`music.credit.${s}`]).toContain(music.sources[s].name);
      expect((ar as Record<string, string>)[`music.credit.${s}`]).toContain(music.sources[s].name);
    }
  });

  it('never offers what the register forbids', () => {
    expect(music.never).toEqual(expect.arrayContaining(['posting a partner track straight to another platform', 'a track that can only be heard, not used (isPreviewOnly)']));
    expect(music.sources.epidemic.skip).toContain('isPreviewOnly');
    expect(music.sources.pixabay.waitsFor.length).toBeGreaterThan(0);
  });
});
