import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { writeAppFiles } from '../src/app-files';

it('says what each of the app’s files weighs as it is sent', () => {
  const root = mkdtempSync(join(tmpdir(), 'files-'));
  const dir = join(root, '_expo/static/js/web');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'a.js'), 'x'.repeat(5000));
  writeFileSync(join(dir, 'a.js.br'), 'x'.repeat(900));
  writeFileSync(join(dir, 'b.js'), 'x'.repeat(200));
  writeAppFiles(root);
  expect(JSON.parse(readFileSync(join(root, 'app-files.json'), 'utf8'))).toEqual({ files: { '/_expo/static/js/web/a.js': 900, '/_expo/static/js/web/b.js': 200 } });
});
