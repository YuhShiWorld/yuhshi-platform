/**
 * Files kept in the browser's own database, in every browser. Safari's private windows refuse a file there and take only
 * its bytes (found by the WebKit checks, 2026-12-25), so a file goes in as bytes with its type and comes out a file
 * again. One kept before that is still a file and stays readable.
 */
export type KeptFile = { type: string; data: ArrayBuffer };

export const toKept = async (f: Blob): Promise<KeptFile> => ({ type: f.type, data: await f.arrayBuffer() });
export const fromKept = (k: KeptFile | Blob): Blob => ('data' in k ? new Blob([k.data], { type: k.type }) : k);
export const keptSize = (k: KeptFile | Blob): number => ('data' in k ? k.data.byteLength : k.size);
