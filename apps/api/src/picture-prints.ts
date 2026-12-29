import type { Db } from '@yuhshi/db';
import type { PictureAbout } from '@yuhshi/providers';
import { imageScan } from '@yuhshi/registers/scan';
import { hamming, nearWords, wordsOf, type PrintStore } from '@yuhshi/scan';
import type { AppContext } from './server';

/**
 * Fingerprints of pictures people see, so a copy of one is noticed (registers/image-scan.v1.json copies): a profile
 * photo that is another member's, and pictures of something for sale that another seller already shows. Only the
 * fingerprint is kept. It counts while its picture is still shown, and goes when the picture has gone.
 */
const C = imageScan.copies;
const PLACES = Object.keys(C.places) as PictureAbout['place'][];

export function dbPrintStore(db: Db, now: () => Date = () => new Date()): PrintStore {
  return {
    async copied(about, print) {
      const near = await db.query<{ place: PictureAbout['place']; picture_id: string; print: string }>(
        'SELECT place, picture_id, print FROM picture_prints WHERE used = $1 AND owner_id <> $2 AND words && $3::int[]', [about.use, about.ownerId, nearWords(print)],
      );
      for (const p of near) {
        if (hamming(p.print, print) > C.pdqMaxDistance) continue;
        // The place comes from the register's own list, never from what someone sent.
        if (PLACES.includes(p.place) && (await db.query(`SELECT 1 FROM ${p.place} WHERE id = $1 AND status = 'shown'`, [p.picture_id])).length) return true;
      }
      return false;
    },
    async keep(about, print) {
      await db.query(
        'INSERT INTO picture_prints (picture_id, place, used, owner_id, print, words, at) VALUES ($1, $2, $3, $4, $5, $6::int[], $7) ON CONFLICT (picture_id) DO UPDATE SET print = EXCLUDED.print, words = EXCLUDED.words',
        [about.id, about.place, about.use, about.ownerId, print, wordsOf(print), now().toISOString()],
      );
    },
  };
}

/** Every hour: a fingerprint goes when its picture has gone. */
export async function sweepPrints(ctx: AppContext): Promise<void> {
  for (const place of PLACES) await ctx.db.query(`DELETE FROM picture_prints p WHERE p.place = $1 AND NOT EXISTS (SELECT 1 FROM ${place} x WHERE x.id = p.picture_id AND x.status IN ('checking', 'shown', 'withheld'))`, [place]);
}
