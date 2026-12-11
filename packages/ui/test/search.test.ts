/** Rule "search" (owner, 2026-12-11): every search field uses findMatches from @yuhshi/registers/find, never its own matching. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(process.cwd(), '..', '..');

describe('rule "search"', () => {
  it('no search field in the app, the console, the site or @yuhshi/ui matches searches its own way', () => {
    const files = (dir: string, out: string[] = []): string[] => {
      for (const name of readdirSync(join(root, dir))) {
        if (['node_modules', 'dist', '.next', 'test'].includes(name)) continue;
        const p = join(dir, name);
        if (statSync(join(root, p)).isDirectory()) files(p, out);
        else if (/\.tsx?$/.test(name)) out.push(p);
      }
      return out;
    };
    const own = /normalize\(['"]NFD['"]\)|\b(query|q|search|needle|typed)\b[\w.()]*\.(trim\(\)\.)?(toLowerCase|toLocaleLowerCase)\(\)|\.(includes|startsWith)\((q|query|search|needle|typed)\b|\b(fold|toLowerCase|toLocaleLowerCase)\([^)]*\)\.includes\(/;
    const found = ['apps/app/src', 'apps/console/components', 'apps/console/app', 'apps/console/lib', 'apps/site/app', 'apps/site/lib', 'packages/ui/src']
      .flatMap((d) => files(d))
      .filter((f) => own.test(readFileSync(join(root, f), 'utf8')));
    expect(found).toEqual([]);
  });
});
