import { lookup } from 'node:dns';
import { lookup as find } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';

/**
 * Fetching a page someone pasted, on YuhShi's server (link previews, registers/link-previews.v1.json). Only GET, only
 * http and https on ports 80 and 443, no cookies or sign-ins, and never an address inside a private network: every
 * connection checks the address it is about to reach (so a name that points somewhere else after the check is caught
 * too), and every redirect is checked again by the caller. Reads stop at the size limit and the time limit.
 */
export type PageResponse = { status: number; type: string; bytes: Uint8Array; location: string | null };
export type PageFetch = (url: string, o: { maxBytes: number; accept: string; timeoutMs: number; userAgent: string }) => Promise<PageResponse>;

/** Addresses a preview may never reach: private, loopback, link-local, carrier, multicast and reserved ranges. */
export function privateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return privateAddress(mapped[1]!);
    return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('ff') || x.startsWith('64:ff9b') || x.startsWith('2001:db8');
  }
  return true;
}

/** How a name is looked up; tests put their own here. */
export const names = { find: async (host: string): Promise<string[]> => (await find(host, { all: true })).map((a) => a.address) };
/** Whether a machine someone named is out on the public internet: every address it has, and there must be one. */
export async function publicHost(host: string): Promise<boolean> {
  const h = host.replace(/^\[|\]$/g, '');
  if (isIP(h)) return !privateAddress(h);
  try {
    const all = await names.find(h);
    return all.length > 0 && !all.some(privateAddress);
  } catch {
    return false;
  }
}

/** Looks a name up and refuses it when any of its addresses is private. */
const checkedLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const list = addresses as unknown as { address: string; family: number }[];
    if (!list.length || list.some((a) => privateAddress(a.address))) return callback(Object.assign(new Error('blocked address'), { code: 'EBLOCKED' }), '', 0);
    const first = list[0]!;
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: typeof list) => void)(null, list);
    callback(null, first.address, first.family);
  });
};

export const safePageFetch: PageFetch = (raw, o) =>
  new Promise((resolve, reject) => {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return reject(new Error('bad address'));
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return reject(new Error('scheme'));
    if (url.port && url.port !== '80' && url.port !== '443') return reject(new Error('port'));
    if (url.username || url.password) return reject(new Error('credentials'));
    if (isIP(url.hostname.replace(/^\[|\]$/g, '')) && privateAddress(url.hostname.replace(/^\[|\]$/g, ''))) return reject(new Error('blocked address'));
    const get = url.protocol === 'https:' ? https.get : http.get;
    const req = get(url, { lookup: checkedLookup, headers: { 'user-agent': o.userAgent, accept: o.accept, 'accept-language': 'en' }, timeout: o.timeoutMs }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const done = () =>
        resolve({ status: res.statusCode ?? 0, type: String(res.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase(), bytes: new Uint8Array(Buffer.concat(chunks)), location: typeof res.headers.location === 'string' ? res.headers.location : null });
      res.on('data', (c: Buffer) => {
        size += c.length;
        if (size > o.maxBytes) {
          chunks.push(c.subarray(0, Math.max(0, o.maxBytes - (size - c.length))));
          res.destroy();
          done();
          return;
        }
        chunks.push(c);
      });
      res.on('end', done);
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error('timeout')), o.timeoutMs);
    req.on('close', () => clearTimeout(timer));
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
