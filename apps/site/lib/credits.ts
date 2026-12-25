/**
 * The open-source credits (registers/licences.v1.json): read from what is installed while the site is built, so the
 * page is always the versions YuhShi really uses, with nothing to keep up by hand. The same list the licence check reads.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import hosting from '../../../registers/hosting.v1.json';
import licences from '../../../registers/licences.v1.json';

export type Credit = { name: string; version: string; licence: string; by: string | null; url: string | null };
export type Work = { name: string; for: string; by: string | null; licence: string; url: string | null };
type Listed = { name: string; versions: string[]; paths: string[]; license: string; author?: string; homepage?: string };

/** The repository, wherever inside it the site is built or tested. */
const root = join(process.cwd(), process.cwd().endsWith(join('apps', 'site')) ? '../..' : '');
const web = (u?: string) => (u && /^https:\/\/[^\s"<>]+$/.test(u) ? u : u && /^http:\/\/[^\s"<>]+$/.test(u) ? u.replace('http:', 'https:') : null);

let listed: Listed[] | null = null;
function packages(): Listed[] {
  if (listed) return listed;
  const out = execFileSync('pnpm', ['-r', 'licenses', 'list', '--prod', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NODE_OPTIONS: '' } });
  listed = Object.values(JSON.parse(out) as Record<string, Listed[]>).flat().sort((a, b) => a.name.localeCompare(b.name, 'en'));
  if (listed.length < 100) throw new Error(`Only ${listed.length} packages were found: install everything before building the site`);
  return listed;
}
export const credits = (): Credit[] => packages().map((p) => ({ name: p.name, version: p.versions.join(', '), licence: p.license.replace(/^\((.*)\)$/, '$1'), by: p.author?.trim() || null, url: web(p.homepage) }));

/** Fonts, drawings and data, then the programs on YuhShi's servers, each once. */
export function works(): { made: Work[]; servers: Work[] } {
  const seen = new Set<string>();
  const servers = hosting.programs.filter((p) => !seen.has(p.name) && seen.add(p.name)).map((p) => ({ name: p.name, for: '', by: null, licence: p.licence, url: null }));
  return { made: licences.alsoUsed.works, servers: servers.sort((a, b) => a.name.localeCompare(b.name, 'en')) };
}

/** Every licence in full, as its makers wrote it, for yuhshi.com/open-source.txt: the same words only once. */
export function licenceTexts(): string {
  const same = new Map<string, string[]>();
  for (const p of packages())
    for (const [i, dir] of p.paths.entries()) {
      const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)([.-].*)?$/i.test(f) && !/\.(js|ts|json)$/i.test(f)).sort();
      const words = files.map((f) => readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n').trim()).filter(Boolean).join('\n\n') || `Licence: ${p.license}${p.author ? `\nBy ${p.author}` : ''}`;
      same.set(words, [...(same.get(words) ?? []), `${p.name} ${p.versions[i] ?? p.versions[0]}`]);
    }
  const line = '='.repeat(80);
  return `The open-source software in YuhShi and its licences\nhttps://yuhshi.com/open-source\n\n${[...same].map(([words, names]) => `${line}\n${names.join('\n')}\n${line}\n\n${words}\n`).join('\n')}`;
}
