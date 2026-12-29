/**
 * What YuhShi's own files weigh as they are sent (NOTICE 129): written once beside them when the image is built, so the app
 * can say what installing takes, with real numbers only, and can keep itself ready without internet.
 */
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = '_expo/static/js/web';
export function appFiles(root: string): Record<string, number> {
  const dir = join(root, DIR);
  return Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.js')).sort().map((f) => {
    const p = join(dir, f);
    return [`/${DIR}/${f}`, statSync(existsSync(`${p}.br`) ? `${p}.br` : p).size];
  }));
}
export function writeAppFiles(root: string): void {
  writeFileSync(join(root, 'app-files.json'), JSON.stringify({ files: appFiles(root) }));
}
