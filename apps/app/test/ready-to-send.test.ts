/** Nothing is sent before everything it needs is there, and people are told what is missing (rule "ready-to-send"; owner, 2026-12-29). */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../src');
const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : e.name.endsWith('.tsx') ? [join(d, e.name)] : []));

/** The value of one attribute, with its own braces counted. */
function valueOf(tag: string, name: string): string | null {
  const at = tag.search(new RegExp(`\\s${name}=\\{`));
  if (at < 0) return null;
  let i = tag.indexOf('{', at);
  const from = i + 1;
  for (let deep = 0; i < tag.length; i++) {
    if (tag[i] === '{') deep++;
    else if (tag[i] === '}' && --deep === 0) return tag.slice(from, i);
  }
  return null;
}

/** Every `<Button …>` with everything between its brackets. */
function buttons(s: string): string[] {
  const out: string[] = [];
  for (let at = s.indexOf('<Button'); at >= 0; at = s.indexOf('<Button', at + 1)) {
    let deep = 0;
    let i = at;
    for (; i < s.length; i++) {
      if (s[i] === '{') deep++;
      else if (s[i] === '}') deep--;
      else if (s[i] === '>' && deep === 0 && s[i - 1] !== '=') break;
    }
    out.push(s.slice(at, i));
  }
  return out;
}

describe('ready to send', () => {
  it('no button goes grey because something is missing or there is no connection: it says so with `needs`', () => {
    const silent = files(SRC).flatMap((f) => buttons(readFileSync(f, 'utf8')).flatMap((b) => {
      const off = valueOf(b, 'disabled');
      return off && /\.trim\(\)|!reason\b|!agreed\b|!read\b|\.length <|^offline|\boffline \|\||[^!]\boffline$|=== 'offline'(?! &&)/.test(off) ? [`${f.slice(SRC.length + 1)}: disabled={${off}}`] : [];
    }));
    expect(silent).toEqual([]);
  });
});
