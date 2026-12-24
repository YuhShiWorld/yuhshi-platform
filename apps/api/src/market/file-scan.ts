/**
 * The virus check's outside service, behind one interface so it can be changed without touching anything else
 * (registers/market.v1.json files.virusCheck). A file is sent, then asked about later: nothing waits on a request.
 * YuhShi's own is ClamAV on a server of its own (owner, 2026-12-24: the one exception to G10, for ClamAV only, running
 * unchanged; `infra/servers/scan-startup.sh`), so no file leaves YuhShi. MetaDefender Cloud (OPSWAT) stays ready beside
 * it: asked only in its private mode, where the file is not shared or kept, and an account without that mode is refused
 * before anything is sent. Neither learns a file's name, or whose it is.
 */
import { openAsBlob } from 'node:fs';
import type {} from '@yuhshi/providers';

/** `waiting`: ask again. `unsure`: it can't look inside (locked, too large, a kind it doesn't know). */
export type ScanAnswer = 'waiting' | 'clean' | 'harmful' | 'unsure';
export interface FileScanner {
  id: string;
  /** The largest file it takes, in bytes. */
  maxBytes(): Promise<number>;
  /** Checked again this many days later, for viruses nobody knew before; left out where each check costs money. */
  againDays?: number;
  /** Sends the file: the answer at once, or its number there to ask about. Throws when the service can't take it now. */
  send(path: string, ext: string): Promise<{ ref: string } | { answer: Exclude<ScanAnswer, 'waiting'> }>;
  /** What it found. Throws when the service doesn't answer or lost the file. */
  answer(ref: string): Promise<ScanAnswer>;
}
declare module '@yuhshi/providers' {
  interface Providers {
    /** The virus check on files sold or handed over; without one, files say they are not checked. Tests pass `TestFileScanner`. */
    fileScan?: FileScanner;
  }
}

/** The harmless file every scanner agrees to find (EICAR), made here in two parts so this source is never flagged. */
export const TEST_VIRUS = ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$', 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'].join('');

/** Tests and local runs: finds only the harmless test file. */
export class TestFileScanner implements FileScanner {
  id = 'test';
  down = false;
  slow = false;
  limit = 1024 * 1024 * 1024;
  sent = 0;
  private found = new Map<string, ScanAnswer>();
  private up() {
    if (this.down) throw new Error('The scanner is down');
  }
  async maxBytes() {
    this.up();
    return this.limit;
  }
  async send(path: string) {
    this.up();
    const ref = `scan-${++this.sent}`;
    this.found.set(ref, Buffer.from(await (await openAsBlob(path)).arrayBuffer()).includes(TEST_VIRUS) ? 'harmful' : 'clean');
    return { ref };
  }
  async answer(ref: string) {
    this.up();
    if (this.slow) return 'waiting' as const;
    const a = this.found.get(ref);
    if (!a) throw new Error('No such file');
    return a;
  }
}

/** OPSWAT's result numbers (opswat.com/docs/mdcloud, "Description of Scan Result Codes"). */
const HARMFUL = new Set([1, 2, 8, 26, 27, 28, 38, 61]);
const TRY_AGAIN = new Set([3, 10, 11, 19, 253]);
export function metadefenderAnswer(body: unknown): ScanAnswer {
  const r = (body as { scan_results?: { scan_all_result_i?: unknown; progress_percentage?: unknown } } | null)?.scan_results;
  const code = r?.scan_all_result_i;
  if (typeof code !== 'number') return 'waiting';
  // A find counts at once; "nothing found" counts only when every engine has finished.
  if (HARMFUL.has(code)) return 'harmful';
  if (code === 254 || code === 255 || r!.progress_percentage !== 100) return 'waiting';
  if (TRY_AGAIN.has(code)) throw new Error(`MetaDefender didn’t check it (${code})`);
  return code === 0 ? 'clean' : 'unsure';
}

type Ask = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: unknown; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
export function metadefender(o: { apiKey: string; fetch: Ask }): FileScanner {
  const base = 'https://api.metadefender.com/v4';
  const ask = async (path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) => {
    const r = await o.fetch(`${base}${path}`, { ...init, headers: { ...init.headers, apikey: o.apiKey } });
    if (!r.ok) throw new Error(`MetaDefender answered ${r.status}`);
    return (await r.json()) as Record<string, unknown>;
  };
  let account: Promise<number> | undefined;
  const maxBytes = () =>
    (account ??= ask('/apikey/').then((a) => {
      if (a.paid_user !== 1) throw new Error('This MetaDefender account has no private mode, so no file is sent to it');
      return (Number(a.max_upload_file_size) || 0) * 1024 * 1024;
    }));
  return {
    id: 'metadefender',
    maxBytes,
    async send(path, ext) {
      await maxBytes();
      const body = new FormData();
      body.append('file', await openAsBlob(path), `file.${ext}`);
      const { data_id: ref } = await ask('/file', { method: 'POST', headers: { samplesharing: '0', privateprocessing: '1' }, body });
      if (typeof ref !== 'string' || !ref) throw new Error('MetaDefender gave the file no number');
      return { ref };
    },
    async answer(ref) {
      return metadefenderAnswer(await ask(`/file/${encodeURIComponent(ref)}`));
    },
  };
}

/** YuhShi's own ClamAV server: it answers at once, and a file is checked again each month against what is known by then. */
export function ownScanner(o: { url: string; secret: string; fetch: Ask }): FileScanner {
  return {
    id: 'clamav',
    againDays: 30,
    maxBytes: async () => 200 * 1024 * 1024,
    async send(path) {
      const r = await o.fetch(`${o.url}/scan`, { method: 'POST', headers: { authorization: `Bearer ${o.secret}`, 'content-type': 'application/octet-stream' }, body: await openAsBlob(path), signal: AbortSignal.timeout(10 * 60_000) });
      if (!r.ok) throw new Error(`The virus check answered ${r.status}`);
      const { answer } = (await r.json()) as { answer?: unknown };
      if (answer !== 'clean' && answer !== 'harmful' && answer !== 'unsure') throw new Error('The virus check gave no answer');
      return { answer };
    },
    async answer() {
      throw new Error('ClamAV answers at once');
    },
  };
}
