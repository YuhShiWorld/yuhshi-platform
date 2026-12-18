import { newId } from '@yuhshi/contracts';
import { media } from '@yuhshi/registers/media';
import type { AppContext } from '../server';
import { audioFileType, takeAudioFile } from '../video';
import { checkSound, matchWords } from './rights';

const AUDIO = media.kinds.audioFile;

/** Words for a sound file that can't be taken, the same wherever one is added. */
export const AUDIO_WORDS = {
  missing: 'Choose a sound file first.',
  unreadable: "This sound file couldn't be read. Choose an MP3, M4A, WAV, OGG or FLAC file.",
  tooBig: `This sound file is too large. Choose one under ${Math.round(AUDIO.pickedMaxBytes / 1048576)} MB.`,
  tooLong: `This sound file is too long. Choose one under ${Math.round(AUDIO.maxSeconds / 60)} minutes.`,
} as const;

/**
 * Takes a chosen sound file (registers/media.v1.json audioFile) for a comment or a YuhShi turn: its type read from its
 * bytes, made clean and small, kept as `kind = 'audio'` with even volume measured. Only the clean copy is kept.
 */
export async function storeAudioFile(
  ctx: AppContext,
  body: unknown,
  userId: string,
  where: { videoId?: string; exchangeId?: string; participants?: string[]; key: (id: string) => string },
): Promise<{ ok: true; id: string; seconds: number } | { ok: false; message: string }> {
  if (!Buffer.isBuffer(body) || !body.length) return { ok: false, message: AUDIO_WORDS.missing };
  if (body.length > AUDIO.pickedMaxBytes) return { ok: false, message: AUDIO_WORDS.tooBig };
  const raw = new Uint8Array(body);
  const type = audioFileType(raw);
  if (!type) return { ok: false, message: AUDIO_WORDS.unreadable };
  const seen = await takeAudioFile(raw, type);
  if (!seen.ok) return { ok: false, message: seen.reason === 'too-long' ? AUDIO_WORDS.tooLong : AUDIO_WORDS.unreadable };
  const now = ctx.now();
  const id = newId('media', now.getTime());
  // The copyright check (registers/rights.v1.json): a sound file matching a registered song is refused.
  const matched = matchWords(await checkSound(ctx.db, now, id, userId, seen.print), 'sound');
  if (matched) return { ok: false, message: matched };
  const key = where.key(id);
  await ctx.files.put(key, seen.clean, AUDIO.keptAs);
  await ctx.db.query(
    "INSERT INTO media_items (id, exchange_id, video_id, owner_id, participants, storage_key, bytes, stored_at, content_type, kind, status, seconds, loudness) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'audio', 'shown', $10, $11)",
    [id, where.exchangeId ?? null, where.videoId ?? null, userId, where.participants ?? [], key, seen.clean.length, now.toISOString(), AUDIO.keptAs, seen.seconds, seen.loudness ? JSON.stringify(seen.loudness) : null],
  );
  return { ok: true, id, seconds: Math.round(seen.seconds) };
}
