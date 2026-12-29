/** A picture someone adds to something of theirs: made again without anything hidden in it, kept in its sizes, and looked at by YuhShi's own check. Used by user tests and portfolios. */
import { newId } from '@yuhshi/contracts';
import { TestImageScanner, type ImageLabel } from '@yuhshi/providers';
import { cleanRebuild, decode } from '@yuhshi/scan';
import { decidePhoto } from './modules/photos';
import { inspect, sizeProblem } from './pictures';
import type { AppContext } from './server';

const KIND = 'listing-preview' as const;
export type PictureStatus = 'checking' | 'shown' | 'held' | 'refused' | 'escalated';
export type KeptPicture = { id: string; storage_key: string; sizes: string; width: number; height: number };
export const NOT_USABLE = 'This picture can’t be used. Choose another one.';

/** What the check says; `null` while it doesn't answer. Files that may not stay are gone before this returns. */
export async function checkPicture(ctx: AppContext, p: Pick<KeptPicture, 'id' | 'storage_key' | 'sizes'>, ownerId: string, raw: Uint8Array, place?: 'portfolio_pictures'): Promise<{ status: PictureStatus; reason: string | null } | null> {
  const seen = inspect(raw);
  if (!seen.ok) return { status: 'refused', reason: null };
  let labels: ImageLabel[];
  try {
    labels = await (ctx.providers.imageScan ?? new TestImageScanner()).scan({ original: raw, pixels: await decode(raw, seen.type), ...(place ? { about: { use: 'listing' as const, place, id: p.id, ownerId } } : {}) });
  } catch {
    return null;
  }
  const d = decidePhoto(labels);
  if (d.status === 'escalated') {
    const key = `evidence/${ownerId}/${p.id}`;
    await ctx.files.put(key, raw, 'application/octet-stream');
    await ctx.db.query("INSERT INTO profile_photos (id, user_id, kind, status, file_key, bytes, rule, created_at, checked_at) VALUES ($1, $2, $3, 'escalated', $4, $5, $6, $7, $7)", [newId('photo'), ownerId, KIND, key, raw.length, d.rule, ctx.now().toISOString()]);
  }
  if (d.status === 'escalated' || d.status === 'refused') for (const s of p.sizes.split(',')) await ctx.files.remove(`${p.storage_key}${s}.webp`);
  await ctx.files.remove(`${p.storage_key}in`);
  return { status: d.status as PictureStatus, reason: d.status === 'held' ? d.rule : null };
}

/** Reads what the phone sent and keeps it under `folder`; or what to tell the person. */
export async function keepPicture(ctx: AppContext, folder: string, data: unknown): Promise<{ picture: KeptPicture; raw: Uint8Array } | { message: string }> {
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
  const key = `${folder}/${id}/`;
  for (const s of rebuilt.sizes) await ctx.files.put(`${key}${s.width}.webp`, s.bytes, 'image/webp');
  await ctx.files.put(`${key}in`, raw, seen.type);
  return { picture: { id, storage_key: key, sizes: rebuilt.sizes.map((s) => s.width).join(','), width: rebuilt.upright.width, height: rebuilt.upright.height }, raw };
}
/** Every file of a picture. */
export const pictureFiles = (p: Pick<KeptPicture, 'storage_key' | 'sizes'>): string[] => [`${p.storage_key}in`, ...p.sizes.split(',').map((s) => `${p.storage_key}${s}.webp`)];
