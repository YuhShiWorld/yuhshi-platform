/**
 * The server's files import each other in circles, and the tests load them in another order than `pnpm start` does. A value
 * read while the files are still loading can work here and stop the real server (2026-12-29), so this loads it the real way.
 */
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

it('loads the way it starts', async () => {
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', "await import('./src/server.ts'); console.log('loaded'); process.exit(0);"], { cwd, timeout: 110_000 });
  expect(stdout).toContain('loaded');
});
