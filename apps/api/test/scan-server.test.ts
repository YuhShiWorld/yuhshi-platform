/** The door to YuhShi's own ClamAV server (infra/servers/scan-startup.sh), run as it is written there against a stand-in for ClamAV. */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { market } from '@yuhshi/registers/market';
import { ownScanner, TEST_VIRUS } from '../src/market/file-scan';

const script = readFileSync(join(import.meta.dirname, '../../../infra/servers/scan-startup.sh'), 'utf8');
const SECRET = 'a-secret-only-for-this-test-0123456789';
let dir: string;
let clamd: Server;
let door: ChildProcess;
let url: string;
/** Reads one INSTREAM and says what ClamAV would. */
const said = (body: Buffer) => (body.includes(TEST_VIRUS) ? 'stream: Eicar-Test-Signature FOUND' : body.includes('LOCKED') ? 'stream: Heuristics.Encrypted.PDF FOUND' : body.includes('BROKEN') ? 'stream: Can’t allocate memory ERROR' : 'stream: OK');

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'yuhshi-scan-'));
  writeFileSync(join(dir, 'scan.py'), script.split("<<'GATEWAY'\n")[1]!.split('\nGATEWAY\n')[0]!);
  writeFileSync(join(dir, 'secret'), SECRET);
  writeFileSync(join(dir, 'daily.cld'), 'signatures');
  clamd = createServer((c) => {
    let got = Buffer.alloc(0);
    c.on('data', (d: Buffer) => {
      got = Buffer.concat([got, d]);
      const parts: Buffer[] = [];
      for (let at = 'zINSTREAM\0'.length; at + 4 <= got.length; ) {
        const n = got.readUInt32BE(at);
        if (n === 0) return void c.end(`${said(Buffer.concat(parts))}\0`);
        parts.push(got.subarray(at + 4, at + 4 + n));
        at += 4 + n;
      }
    });
  });
  await new Promise<void>((r) => clamd.listen(join(dir, 'clamd.ctl'), r));
  const port = await new Promise<number>((r) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => r(p));
    });
  });
  url = `http://127.0.0.1:${port}`;
  door = spawn('python3', [join(dir, 'scan.py')], { env: { ...process.env, CLAMD: join(dir, 'clamd.ctl'), SIGNATURES: dir, CREDENTIALS_DIRECTORY: dir, PORT: String(port) }, stdio: 'ignore' });
  for (let i = 0; i < 100; i += 1) {
    if (await fetch(url, { method: 'POST' }).then(() => true, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('The door did not open');
}, 20_000);
afterAll(() => {
  door?.kill();
  clamd?.close();
  rmSync(dir, { recursive: true, force: true });
});
const scan = (words: string | Buffer, secret = SECRET) => {
  writeFileSync(join(dir, 'in'), words);
  return ownScanner({ url, secret, fetch: fetch as never }).send(join(dir, 'in'), 'pdf');
};

describe('YuhShi’s own virus check', () => {
  it('answers clean, harmful or unsure, also for a file sent in many pieces', async () => {
    expect(await scan('A clean book.')).toEqual({ answer: 'clean' });
    expect(await scan(TEST_VIRUS)).toEqual({ answer: 'harmful' });
    expect(await scan('LOCKED')).toEqual({ answer: 'unsure' });
    expect(await scan(Buffer.concat([Buffer.alloc(3_000_000, 'a'), Buffer.from(TEST_VIRUS)]))).toEqual({ answer: 'harmful' });
  });
  it('never passes a file that was not checked, refuses strangers, and stops when its signatures are old', async () => {
    await expect(scan('BROKEN')).rejects.toThrow('503');
    await expect(scan('A clean book.', 'someone-elses-secret-0123456789-0123')).rejects.toThrow('401');
    const old = new Date(Date.now() - 8 * 86_400_000);
    for (const f of ['daily.cld', 'scan.py', 'secret', 'in']) utimesSync(join(dir, f), old, old);
    writeFileSync(join(dir, 'in'), 'A clean book.');
    utimesSync(join(dir, 'in'), old, old);
    await expect(ownScanner({ url, secret: SECRET, fetch: fetch as never }).send(join(dir, 'in'), 'pdf')).rejects.toThrow('503');
  });
  it('is ClamAV from Debian, unchanged, on a server of its own, and takes files as large as YuhShi does', () => {
    expect(script).toContain('apt-get install -y -qq clamav-daemon clamav-freshclam');
    expect(script).toContain('/etc/yuhshi/server.env');
    expect(script).toContain('metadata.google.internal');
    const most = market.files.maxBytes / 1024 / 1024;
    for (const k of ['StreamMaxLength', 'MaxFileSize']) expect(Number(new RegExp(`^${k} (\\d+)M$`, 'm').exec(script)![1])).toBeGreaterThan(most);
    expect(script).toMatch(/^AlertExceedsMax yes$/m);
    expect(market.files.virusCheck.service).toContain('the one exception to G10, for ClamAV only');
  });
});
