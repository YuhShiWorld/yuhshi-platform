/** Pictures of what a user test tries (registers/insights.v1.json test): made again without anything hidden in them, checked like every picture, and seen only by the business's team, staff and people who started the test. */
import type { Db } from '@yuhshi/db';
import { checkPicture, keepPicture, NOT_USABLE, type PictureStatus } from './checked-picture';
import type { AppContext } from './server';

export type SurveyPicture = { id: string; survey_id: string; status: PictureStatus; storage_key: string; sizes: string; width: number; height: number };

/** In the order the business added them. */
export async function surveyPictures(db: Db, s: { id: string; pictures: string[] }): Promise<SurveyPicture[]> {
  if (!s.pictures.length) return [];
  const rows = await db.query<SurveyPicture>('SELECT * FROM survey_pictures WHERE survey_id = $1', [s.id]);
  return s.pictures.map((id) => rows.find((p) => p.id === id)).filter((p): p is SurveyPicture => !!p);
}

async function scan(ctx: AppContext, p: Pick<SurveyPicture, 'id' | 'storage_key' | 'sizes'>, ownerId: string, raw: Uint8Array): Promise<PictureStatus> {
  const d = await checkPicture(ctx, p, ownerId, raw);
  if (d) await ctx.db.query('UPDATE survey_pictures SET status = $2, reason = $3 WHERE id = $1', [p.id, d.status, d.reason]);
  return d?.status ?? 'checking';
}

export async function addSurveyPicture(ctx: AppContext, surveyId: string, userId: string, data: unknown): Promise<{ id: string } | { message: string }> {
  const kept = await keepPicture(ctx, `surveys/${surveyId}`, data);
  if ('message' in kept) return kept;
  const p = kept.picture;
  await ctx.db.query("INSERT INTO survey_pictures (id, survey_id, status, storage_key, sizes, width, height, created_at) VALUES ($1, $2, 'checking', $3, $4, $5, $6, $7)", [p.id, surveyId, p.storage_key, p.sizes, p.width, p.height, ctx.now().toISOString()]);
  const status = await scan(ctx, p, userId, kept.raw);
  return status === 'refused' || status === 'escalated' ? { message: NOT_USABLE } : { id: p.id };
}

/** Pictures the check didn't answer for are looked at again. */
export async function sweepSurveyPictures(ctx: AppContext): Promise<{ scanned: number }> {
  let scanned = 0;
  for (const p of await ctx.db.query<SurveyPicture & { maker_id: string | null }>("SELECT p.*, s.maker_id FROM survey_pictures p JOIN surveys s ON s.id = p.survey_id WHERE p.status = 'checking' ORDER BY p.created_at LIMIT 20")) {
    const file = await ctx.files.get(`${p.storage_key}in`);
    if (!file || !p.maker_id) continue;
    const got = await scan(ctx, p, p.maker_id, file.bytes);
    if (got === 'refused' || got === 'escalated') await ctx.db.query('UPDATE surveys SET pictures = array_remove(pictures, $2) WHERE id = $1', [p.survey_id, p.id]);
    if (got !== 'checking') scanned += 1;
  }
  return { scanned };
}
