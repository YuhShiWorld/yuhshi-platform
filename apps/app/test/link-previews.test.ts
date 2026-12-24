/**
 * Writing bars (owner, 2026-12-18): photos and videos from the camera icon, everything else under ＋, no voice notes
 * anywhere, and a preview card for a pasted link in every writing bar and thread (registers/link-previews.v1.json).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { media } from '@yuhshi/registers/media';
import { video } from '@yuhshi/registers/video';
import { webParts } from '../src/components/Mentions';

const SRC = join(__dirname, '..', 'src');
const all = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
const files = all(SRC).map((f) => ({ f, text: readFileSync(f, 'utf8') }));
const composers = (t: string) => (t.match(/<Composer\s/g) ?? []).length;
const bars = files.filter((x) => composers(x.text) > 0);

/** The one place where a pasted address is refused, not shown: an order's own conversation (L18; registers/work.v1.json talk.refuses). A card would promise what the server then says no to. */
const REFUSES_LINKS = ['WorkJob.tsx', 'CampaignPlace.tsx'];

describe('writing bars (owner, 2026-12-18)', () => {
  it('every writing bar passes its link card while writing', () => {
    expect(bars.reduce((n, x) => n + composers(x.text), 0)).toBeGreaterThanOrEqual(7);
    for (const { f, text } of bars) {
      const count = REFUSES_LINKS.some((x) => f.endsWith(x)) ? 0 : composers(text);
      expect((text.match(/\blink=\{linkWhileWriting\(/g) ?? []).length, f).toBe(count);
    }
  });

  it('a camera icon picks photos and videos together; ＋ never offers a photo or a video', () => {
    for (const { f, text } of files.filter((x) => /icon="camera"/.test(x.text) && composers(x.text) > 0)) {
      expect(text, f).toContain('<MediaButton');
      expect(text, f).not.toMatch(/\{ id: '(camera|video|voice)', label/);
    }
  });

  it('there are no voice notes anywhere: no recorder for them, no voice kind, no voice words', () => {
    for (const { f, text } of files) {
      expect(text, f).not.toMatch(/VoiceButton|voiceStart|comment-media\/voice|\/voice['`/]|turn\.recordVoice|turn\.chip\.voice/);
    }
    expect('voiceNote' in media.kinds).toBe(false);
    expect(video.comments.attachments.kinds).not.toContain('voice');
  });

  it('web addresses in the words can be tapped, and the words around them stay as written', () => {
    const p = webParts('Recipe: example.org/jollof. Thanks @ama.mensah');
    expect(p.map((x) => x.text).join('')).toBe('Recipe: example.org/jollof. Thanks @ama.mensah');
    expect(p.filter((x) => x.url).map((x) => x.url)).toEqual(['https://example.org/jollof']);
  });
});
