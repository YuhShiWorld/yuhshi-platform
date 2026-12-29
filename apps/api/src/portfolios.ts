/** Portfolios (registers/portfolios.v1.json): what a piece shows to whom, and the pictures in it. */
import type { Db } from '@yuhshi/db';
import type { PortfolioAudience, PortfolioThing } from '@yuhshi/registers/portfolios';
import { mayLook } from '@yuhshi/registers/portfolios';
import { thingOf } from './ads';
import { checkPicture, keepPicture, NOT_USABLE, pictureFiles, type PictureStatus } from './checked-picture';
import { mutualsOf } from './modules/calls-shared';
import type { AppContext } from './server';

export type Portfolio = { user_id: string; line: string; about: string; kinds: string[]; audience: PortfolioAudience; on_site: boolean; words_off: string | null; decided_at: string | Date | null; created_at: string | Date; updated_at: string | Date };
export type Piece = { id: string; user_id: string; title: string; about: string; part: string; year: number | null; thing_kind: PortfolioThing | null; thing_id: string | null; pictures: string[]; place: number; off_reason: string | null; decided_at: string | Date | null; created_at: string | Date; updated_at: string | Date };
export type PiecePicture = { id: string; piece_id: string; user_id: string; status: PictureStatus; reason: string | null; storage_key: string; sizes: string; width: number; height: number; created_at: string | Date };

export const portfolioOf = async (db: Db, userId: string) => (await db.query<Portfolio>('SELECT * FROM portfolios WHERE user_id = $1', [userId]))[0] ?? null;
export const piecesOf = (db: Db, userId: string) => db.query<Piece>('SELECT * FROM portfolio_pieces WHERE user_id = $1 ORDER BY place, id', [userId]);
export const picturesOf = async (db: Db, pieceIds: string[]) => (pieceIds.length ? db.query<PiecePicture>("SELECT * FROM portfolio_pictures WHERE piece_id = ANY($1) AND status NOT IN ('refused', 'escalated')", [pieceIds]) : []);

/** Whether this person may open it. Blocks are asked by the caller, which knows them already. Null viewer: someone on yuhshi.com. */
export async function mayOpen(db: Db, p: Portfolio, viewerId: string | null): Promise<boolean> {
  // On yuhshi.com a private profile is closed, and its portfolio with it.
  if (viewerId === null) return p.audience === 'everyone' && p.on_site && !(await db.query("SELECT 1 FROM profile_modes WHERE user_id = $1 AND (private OR state = 'hidden')", [p.user_id])).length;
  if (viewerId === p.user_id) return true;
  if ((await db.query("SELECT 1 FROM profile_modes WHERE user_id = $1 AND state = 'hidden'", [p.user_id])).length) return false;
  return mayLook(p.audience, { owner: false, connected: p.audience === 'connected' && (await mutualsOf(db, p.user_id)).includes(viewerId) });
}

/** A thing of theirs on YuhShi, while everyone can open it there; and never for someone its owner left out. */
export async function thingFor(db: Db, p: Pick<Piece, 'user_id' | 'thing_kind' | 'thing_id'>, viewerId: string | null, now: Date): Promise<{ kind: PortfolioThing; id: string; title: string } | null> {
  if (!p.thing_kind || !p.thing_id) return null;
  const t = await thingOf(db, p.thing_kind, p.thing_id, now);
  if (!t?.live || t.owner !== p.user_id) return null;
  if (p.thing_kind === 'video') {
    const left = (await db.query<{ except_ids: string[] | null }>('SELECT except_ids FROM video_posts WHERE id = $1', [p.thing_id]))[0]?.except_ids ?? [];
    if (viewerId === null ? left.length : left.includes(viewerId)) return null;
  }
  return { kind: p.thing_kind, id: p.thing_id, title: t.title };
}

/** The pieces this viewer sees, in the owner's order: with a picture that passed, or a thing that is open. Taken down ones are only in the owner's own list. */
export async function shownPieces(db: Db, userId: string, viewerId: string | null, now: Date) {
  const rows = (await piecesOf(db, userId)).filter((p) => !p.off_reason);
  const pics = await picturesOf(db, rows.map((r) => r.id));
  const out = [];
  for (const p of rows) {
    const pictures = p.pictures.map((id) => pics.find((x) => x.id === id && x.status === 'shown')).filter((x): x is PiecePicture => !!x).map((x) => ({ id: x.id, width: x.width, height: x.height }));
    const thing = await thingFor(db, p, viewerId, now);
    if (pictures.length || thing) out.push({ id: p.id, title: p.title, about: p.about, part: p.part, year: p.year, pictures, thing: thing && { kind: thing.kind, id: thing.id } });
  }
  return out;
}

async function scan(ctx: AppContext, p: Pick<PiecePicture, 'id' | 'storage_key' | 'sizes'>, ownerId: string, raw: Uint8Array): Promise<PictureStatus> {
  const d = await checkPicture(ctx, p, ownerId, raw, 'portfolio_pictures');
  if (d) await ctx.db.query('UPDATE portfolio_pictures SET status = $2, reason = $3 WHERE id = $1', [p.id, d.status, d.reason]);
  return d?.status ?? 'checking';
}
export async function addPiecePicture(ctx: AppContext, piece: Piece, data: unknown): Promise<{ id: string } | { message: string }> {
  const kept = await keepPicture(ctx, `portfolios/${piece.user_id}`, data);
  if ('message' in kept) return kept;
  const p = kept.picture;
  await ctx.db.query("INSERT INTO portfolio_pictures (id, piece_id, user_id, status, storage_key, sizes, width, height, created_at) VALUES ($1, $2, $3, 'checking', $4, $5, $6, $7, $8)", [p.id, piece.id, piece.user_id, p.storage_key, p.sizes, p.width, p.height, ctx.now().toISOString()]);
  const status = await scan(ctx, p, piece.user_id, kept.raw);
  return status === 'refused' || status === 'escalated' ? { message: NOT_USABLE } : { id: p.id };
}
/** Takes pictures away with their files. What YuhShi's check kept as evidence has its own place and its own rule. */
export async function dropPictures(ctx: AppContext, where: { pieceId: string } | { ids: string[] }): Promise<void> {
  const rows = await ctx.db.query<PiecePicture>('pieceId' in where ? 'DELETE FROM portfolio_pictures WHERE piece_id = $1 RETURNING *' : 'DELETE FROM portfolio_pictures WHERE id = ANY($1) RETURNING *', ['pieceId' in where ? where.pieceId : where.ids]);
  for (const f of rows.flatMap(pictureFiles)) await ctx.files.remove(f);
}
/** Pictures the check didn't answer for are looked at again; ones no piece holds any more go. */
export async function sweepPortfolioPictures(ctx: AppContext): Promise<{ scanned: number }> {
  let scanned = 0;
  for (const p of await ctx.db.query<PiecePicture>("SELECT * FROM portfolio_pictures WHERE status = 'checking' ORDER BY created_at LIMIT 20")) {
    const file = await ctx.files.get(`${p.storage_key}in`);
    if (!file) continue;
    const got = await scan(ctx, p, p.user_id, file.bytes);
    if (got === 'refused' || got === 'escalated') await ctx.db.query('UPDATE portfolio_pieces SET pictures = array_remove(pictures, $2) WHERE id = $1', [p.piece_id, p.id]);
    if (got !== 'checking') scanned += 1;
  }
  return { scanned };
}
