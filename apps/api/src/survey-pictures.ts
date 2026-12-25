/** Pictures of what a user test tries (registers/insights.v1.json test): made again without anything hidden in them, checked like every picture, and seen only by the business's team, staff and people who started the test. */
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestImageScanner, type ImageLabel } from '@yuhshi/providers';
import { cleanRebuild, decode } from '@yuhshi/scan';
import { decidePhoto } from './modules/photos';
import { inspect, sizeProblem } from './pictures';
import type { AppContext } from './server';

const KIND = 'listing-preview' as const;
export type SurveyPicture = { id: string; survey_id: string; status: 'checking' | 'shown' | 'held' | 'refused' | 'escalated'; storage_key: string; sizes: string; width: number; height: number };

/** In the order the business added them. */
export async function surveyPictures(db: Db, s: { id: string; pictures: string[] }): Promise<SurveyPicture[]> {
  if (!s.pictures.length) return [];
  const rows = await db.query<SurveyPicture>('SELECT * FROM survey_pictures WHERE survey_id = $1', [s.id]);
  return s.pictures.map((id) => rows.find((p) => p.id === id)).filter((p): p is SurveyPicture => !!p);
}

async function scan(ctx: AppContext, p: SurveyPicture, ownerId: string, raw: Uint8Array): Promise<SurveyPicture['status']> {
  const seen = inspect(raw);
  if (!seen.ok) return 'refused';
  let labels: ImageLabel[];
  try {
    labels = await (ctx.providers.imageScan ?? new TestImageScanner()).scan({ original: raw, pixels: await decode(raw, seen.type) });
  } catch {
    return 'checking';
  }
  const d = decidePhoto(labels);
  if (d.status === 'escalated') {
    const key = `evidence/${ownerId}/${p.id}`;
    await ctx.files.put(key, raw, 'application/octet-stream');
    await ctx.db.query("INSERT INTO profile_photos (id, user_id, kind, status, file_key, bytes, rule, created_at, checked_at) VALUES ($1, $2, $3, 'escalated', $4, $5, $6, $7, $7)", [newId('photo'), ownerId, KIND, key, raw.length, d.rule, ctx.now().toISOString()]);
  }
  if (d.status === 'escalated' || d.status === 'refused') for (const s of p.sizes.split(',')) await ctx.files.remove(`${p.storage_key}${s}.webp`);
  await ctx.files.remove(`${p.storage_key}in`);
  await ctx.db.query('UPDATE survey_pictures SET status = $2, reason = $3 WHERE id = $1', [p.id, d.status, d.status === 'held' ? d.rule : null]);
  return d.status as SurveyPicture['status'];
}

export async function addSurveyPicture(ctx: AppContext, surveyId: string, userId: string, data: unknown): Promise<{ id: string } | { message: string }> {
  if (typeof data !== 'string') return { message: 'Choose a picture.' };
  const raw = Uint8Array.from(Buffer.from(data, 'base64'));
  const seen = inspect(raw);
  if (!seen.ok) return { message: 'This file is not a picture we can use. Choose a still PNG, JPEG or WebP picture.' };
  const size = sizeProblem(KIND, seen.width, seen.height, raw.length);
  if (size) return { message: size.reason === 'too-small' ? `This picture is too small. Choose one at least ${size.limit} pixels wide.` : 'This picture is too large or too long. Choose another one.' };
  let rebuilt: Awaited<ReturnType<typeof cleanRebuild>>;
  try {
    rebuilt = await cleanRebuild(raw, seen.type, KIND);
  } catch {
    return { message: 'This picture couldn’t be read. Try another one.' };
  }
  const id = newId('photo', ctx.now().getTime());
  const key = `surveys/${surveyId}/${id}/`;
  for (const s of rebuilt.sizes) await ctx.files.put(`${key}${s.width}.webp`, s.bytes, 'image/webp');
  await ctx.files.put(`${key}in`, raw, seen.type);
  const p: SurveyPicture = { id, survey_id: surveyId, status: 'checking', storage_key: key, sizes: rebuilt.sizes.map((s) => s.width).join(','), width: rebuilt.upright.width, height: rebuilt.upright.height };
  await ctx.db.query("INSERT INTO survey_pictures (id, survey_id, status, storage_key, sizes, width, height, created_at) VALUES ($1, $2, 'checking', $3, $4, $5, $6, $7)", [id, surveyId, key, p.sizes, p.width, p.height, ctx.now().toISOString()]);
  const status = await scan(ctx, p, userId, raw);
  return status === 'refused' || status === 'escalated' ? { message: 'This picture can’t be used. Choose another one.' } : { id };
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
