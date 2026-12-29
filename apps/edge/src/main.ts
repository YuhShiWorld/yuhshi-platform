/** Starts one of YuhShi's two addresses, with the Next.js server it needs beside it. */
import { loadLanguages } from '@yuhshi/i18n';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import addresses from '../../../registers/addresses.v1.json';
import { edge } from './server';

const serve = process.env.YUHSHI_SERVE === 'site' ? 'site' : 'app';
const api = process.env.YUHSHI_API_ORIGIN;
if (!api) throw new Error('YUHSHI_API_ORIGIN is needed: where the API answers');
const apps = join(import.meta.dirname, '..', '..');
const inside = 3001;
// Next.js is started without a name of its own (-H): then it knows its own pages however it is asked. Named 127.0.0.1 it
// took them for another server's, and every English page of yuhshi.com answered with an error; named localhost it could
// not be reached inside a container. It is asked by number, which no machine has to look up; only PORT is open outside.
const here = '127.0.0.1';
const dir = join(apps, serve === 'site' ? 'site' : 'console');
const next = spawn(process.execPath, [join(dir, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(inside)], { cwd: dir, stdio: 'inherit', env: { ...process.env, PORT: String(inside) } });
// Without it half the address is gone: stop, and the host starts a whole one.
next.on('exit', (code) => process.exit(code || 1));
for (const s of ['SIGTERM', 'SIGINT'] as const)
  process.on(s, () => {
    next.removeAllListeners('exit');
    next.kill(s);
    process.exit(0);
  });
const local = `http://${here}:${inside}`;
const server = edge({ serve, api, console: local, site: local, files: join(apps, 'app', 'dist'), password: process.env.YUHSHI_PRIVATE_PASSWORD || null, links: addresses.items.appLinks, h2c: process.env.YUHSHI_H2C === '1', closed: process.env.YUHSHI_MAINTENANCE === '1' });
// Asked for only once the Next.js server answers, so nobody meets a half-open door.
for (let i = 0; i < 120; i++) {
  if (await fetch(local + (serve === 'app' ? '/staff' : '/robots.txt')).then(() => true, () => false)) break;
  if (i === 119) {
    // A door with nothing behind it is worse than none: the host starts a whole one.
    console.error(`YuhShi ${serve}: the pages' server did not answer in a minute`);
    next.kill();
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 500));
}
// The closed page speaks every language YuhShi has; until its words are read, it is English.
void loadLanguages().catch((e: Error) => console.error(e.message));
server.listen(Number(process.env.PORT ?? 8080), '0.0.0.0', () => console.log(`YuhShi ${serve} is open`));
