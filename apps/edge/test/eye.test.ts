import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('the private door draws the official eye, shown and crossed out (rule "show-hide")', () => {
  const gate = readFileSync(join(__dirname, '../src/gate.ts'), 'utf8');
  const icons = readFileSync(join(__dirname, '../../../packages/icons/src/index.ts'), 'utf8');
  for (const name of ['show', 'hide']) {
    const svg = JSON.parse(new RegExp(`"${name}": \\{\\s*"group": "[^"]*",\\s*"svg": ("(?:[^"\\\\]|\\\\.)*")`).exec(icons)![1]!) as string;
    expect(gate).toContain(svg.replace(/^.*?<\/title>|<\/svg>$/g, ''));
  }
});
