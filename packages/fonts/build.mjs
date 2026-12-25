/**
 * Puts Noto beside the app and the public site (public/fonts, never in git), one small style file for each script, so
 * a reader only ever fetches the scripts of the languages they read, and of those only the pieces a page shows.
 * Latin letters stay Figtree's; `latin` holds only the letters Figtree lacks (Noto Sans). The four Han styles are kept
 * apart because the same sign is drawn differently in China, Taiwan, Japan and Korea.
 * Every piece carries a mark of its own content in its name, so it is kept for good once fetched.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const here = import.meta.dirname;
const require = createRequire(import.meta.url);
const packages = Object.keys(JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).dependencies);
const { scripts } = JSON.parse(readFileSync(join(here, '..', '..', 'registers', 'scripts.v1.json'), 'utf8'));
const outs = ['app', 'site'].map((a) => join(here, '..', '..', 'apps', a, 'public', 'fonts'));
for (const o of outs) {
  rmSync(o, { recursive: true, force: true });
  mkdirSync(o, { recursive: true });
}
let files = 0;
for (const [script, { font }] of Object.entries(scripts)) {
  if (font === 'Noto Sans') continue; // Cyrillic and Greek are in Noto Sans itself, which everyone gets as `latin`.
  const short = script === 'latin' ? 'noto-sans' : font.toLowerCase().replaceAll(' ', '-');
  const name = packages.find((p) => p.endsWith(`/${short}`));
  if (!name) throw new Error(`No font package for ${script} (${font}): add it to packages/fonts/package.json`);
  const from = require.resolve(`${name}/index.css`);
  let css = '';
  for (const [, face] of readFileSync(from, 'utf8').matchAll(/@font-face \{([^}]*)\}/g)) {
    const file = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(face)[1];
    if (/-(latin-(wght|400)|math-|symbols-)/.test(file)) continue;
    if (script !== 'latin' && /-(latin-ext|vietnamese|cyrillic|cyrillic-ext|greek|greek-ext)-/.test(file)) continue;
    const get = (p) => new RegExp(`${p}: ([^;]+);`).exec(face)?.[1];
    const path = join(dirname(from), 'files', file);
    const kept = file.replace('.woff2', `.${createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 16)}.woff2`);
    // Shown only if it is there at once; otherwise the device's own font stays for this visit, so words never jump.
    const range = get('unicode-range');
    // Lines are as tall as Figtree's in every script (its own ascent and descent), so a line keeps its height in every
    // language. Noto's taller lines made Firefox count one-line labels in Arabic as cut off.
    css += `@font-face{font-family:'${script === 'latin' ? 'Noto Sans' : font}';font-style:normal;font-display:optional;ascent-override:95%;descent-override:25%;line-gap-override:0%;font-weight:${get('font-weight')};src:url(${kept}) format('woff2')${range ? `;unicode-range:${range.replaceAll(' ', '')}` : ''}}\n`;
    for (const o of outs) copyFileSync(path, join(o, kept));
    files++;
  }
  if (!css) throw new Error(`Nothing left of ${font} for ${script}`);
  for (const o of outs) writeFileSync(join(o, `${script}.css`), css);
}
console.log(`Noto: ${files} pieces for ${packages.length} fonts`);
