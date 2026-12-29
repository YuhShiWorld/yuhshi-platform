/** Keeps, reads and removes a file with the S3_* settings it was started with: before they are used, and in the server's check. */
import { S3FileStore } from './s3-files';

const e = process.env;
const s = new S3FileStore({ endpoint: e.S3_ENDPOINT ?? '', region: e.S3_REGION ?? 'auto', bucket: e.S3_BUCKET ?? '', accessKeyId: e.S3_ACCESS_KEY_ID ?? '', secretAccessKey: e.S3_SECRET_ACCESS_KEY ?? '', fetch: (u, i) => fetch(u, i) });
const bytes = new Uint8Array(3_000_000).fill(7);
const must = (ok: boolean, what: string) => {
  if (!ok) throw new Error(what);
};
await s.put('check/a b.bin', bytes, 'application/octet-stream');
must((await s.size('check/a b.bin')) === bytes.length, 'A file came back with another size');
await s.putStream('check/c.bin', new Blob([bytes]).stream(), bytes.length, 'application/octet-stream');
must(await s.has('check/c.bin'), 'A streamed file was not kept');
await s.remove('check/a b.bin');
await s.remove('check/c.bin');
must(!(await s.has('check/c.bin')), 'A file was not removed');
console.log('Storage works.');
