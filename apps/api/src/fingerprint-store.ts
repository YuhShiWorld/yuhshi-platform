import type { Db } from '@yuhshi/db';
import type { FingerprintStore, ListedFingerprint } from '@yuhshi/scan';
import { imageScan } from '@yuhshi/registers/scan';
import { dbPrintStore } from './picture-prints';

/**
 * Fingerprint lists in the database (Image Upload Criteria Framework, check 9). Holds fingerprints only, never
 * pictures, and never says whose picture matched. Lists are the child-protection bodies' (added when CruxOmni
 * Group's access is granted) and YuhShi's own confirmed cases.
 */
export function dbFingerprintStore(db: Db): FingerprintStore {
  return {
    prints: dbPrintStore(db),
    async exact(kind, value) {
      return db.query<ListedFingerprint>('SELECT list, kind, value FROM picture_fingerprints WHERE kind = $1 AND value = $2', [kind, value.toLowerCase()]);
    },
    async pdqEntries() {
      return db.query<ListedFingerprint>("SELECT list, kind, value FROM picture_fingerprints WHERE kind = 'pdq'");
    },
  };
}

/** Adds fingerprints to a list named in the image scan register. Unknown lists and malformed values are refused. */
export async function addFingerprints(db: Db, list: string, entries: { kind: 'md5' | 'sha1' | 'pdq'; value: string }[], at: Date): Promise<number> {
  if (!(list in imageScan.fingerprints.lists)) throw new Error(`unknown fingerprint list: ${list}`);
  const length = { md5: 32, sha1: 40, pdq: 64 } as const;
  let added = 0;
  for (const e of entries) {
    const value = e.value.trim().toLowerCase();
    if (!new RegExp(`^[0-9a-f]{${length[e.kind]}}$`).test(value)) throw new Error(`malformed ${e.kind} fingerprint`);
    const r = await db.query('INSERT INTO picture_fingerprints (list, kind, value, added_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING 1', [list, e.kind, value, at.toISOString()]);
    added += r.length;
  }
  return added;
}
