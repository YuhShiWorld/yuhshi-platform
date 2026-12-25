import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import languages from '../../../registers/languages.v1.json';
import scripts from '../../../registers/scripts.v1.json';
import { fontFor, fontStyles, lightFontStyles } from '../src/index';

const out = join(import.meta.dirname, '..', '..', '..', 'apps', 'app', 'public');

describe('YuhShi’s own fonts for every script', () => {
  it('has a font for each of the 122 languages, from the scripts register', () => {
    for (const l of languages.languages) {
      const { font } = scripts.scripts[l.script as keyof typeof scripts.scripts];
      const css = fontStyles([l.code]).map((f) => readFileSync(join(out, f), 'utf8')).join('');
      expect(css, l.code).toContain(`font-family:'${font === 'Figtree' ? 'Noto Sans' : font}'`);
      expect(fontFor(l.code), l.code).toBe(font === 'Figtree' ? null : font);
    }
    const latin = readFileSync(join(out, 'fonts', 'latin.css'), 'utf8');
    for (const range of ['latin-ext', 'vietnamese', 'cyrillic', 'greek']) expect(latin).toContain(`noto-sans-${range}-wght`);
  });
  it('leaves Latin to Figtree, never makes words jump, and every piece is there for good', () => {
    for (const f of readdirSync(join(out, 'fonts')).filter((x) => x.endsWith('.css'))) {
      const css = readFileSync(join(out, 'fonts', f), 'utf8');
      expect(css).not.toMatch(/-latin-(wght|400)/);
      expect(css.match(/font-display:optional/g)?.length).toBe(css.match(/@font-face/g)?.length);
      // Lines as tall as Figtree's in every script.
      expect(css.match(/ascent-override:95%;descent-override:25%;line-gap-override:0%/g)?.length).toBe(css.match(/@font-face/g)?.length);
      for (const [, file] of css.matchAll(/url\(([^)]+)\)/g)) {
        expect(file).toMatch(/\.[0-9a-f]{16}\.woff2$/);
        expect(existsSync(join(out, 'fonts', file!)), file).toBe(true);
      }
    }
  });
  it('Data Saver and Lite fetch only what many phones cannot draw at all', () => {
    expect(lightFontStyles(['ar', 'en', 'ja'])).toEqual([]);
    expect(lightFontStyles(['dz', 'en'])).toEqual(['/fonts/tibetan.css']);
  });
  it('a reader gets only the scripts of the languages they read', () => {
    expect(fontStyles(['en', 'fr'])).toEqual(['/fonts/latin.css']);
    expect(fontStyles(['ru'])).toEqual(['/fonts/latin.css']);
    expect(fontStyles(['ar', 'en', 'fa'])).toEqual(['/fonts/latin.css', '/fonts/arabic.css']);
  });
});
