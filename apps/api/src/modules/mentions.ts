import type { Db } from '@yuhshi/db';
import { mayMention, mentionsIn } from '@yuhshi/registers/video';

/**
 * @mentions (registers/video.v1.json comments.mentions, owner 2026-12-08 and 2026-12-09): in YuhComments and in a video's
 * own words alike (title, description, a text YuhYarn's card). You can mention someone only if one of you keeps up
 * with the other; never someone blocked either way (refused with the same words, so a block is never revealed); in a
 * thread, the person replied to always. Names that find nobody stay plain words.
 */
type Found = { id: string; username: string; blocked: boolean; keep: boolean };

async function found(db: Db, userId: string, names: readonly string[]): Promise<Found[]> {
  if (!names.length) return [];
  return db.query<Found>(
    `SELECT n.owner_id AS id, n.name AS username,
            EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = n.owner_id) OR (b.blocker_id = n.owner_id AND b.blocked_id = $1)) AS blocked,
            EXISTS (SELECT 1 FROM keep_up k WHERE (k.user_id = $1 AND k.creator_id = n.owner_id) OR (k.user_id = n.owner_id AND k.creator_id = $1)) AS keep
       FROM usernames n WHERE n.status = 'current' AND lower(n.name) = ANY($2)`,
    [userId, [...names]],
  );
}

export const notAllowed = (username: string) => `You can mention @${username} only if one of you keeps up with the other.`;

/** The first refusal for these words, or null; also the people they reach (never the writer). */
export async function checkMentions(db: Db, userId: string, texts: readonly (string | null | undefined)[], replyTo: string | null = null): Promise<{ problem: string | null; reach: string[] }> {
  const names = [...new Set(texts.flatMap((t) => (t ? mentionsIn(t) : [])))];
  const reach: string[] = [];
  for (const r of await found(db, userId, names)) {
    if (!mayMention({ self: r.id === userId, blocked: r.blocked, repliedTo: r.id === replyTo, keepUpEitherWay: r.keep })) return { problem: notAllowed(r.username), reach: [] };
    if (r.id !== userId) reach.push(r.id);
  }
  return { problem: null, reach };
}

/**
 * For the box being typed in: which handles will reach someone (lit up as a person) and which can't be used (shown
 * with the reason before sending). Handles that find nobody are in neither list: they stay plain words.
 */
export async function mentionHints(db: Db, userId: string, names: readonly string[], replyTo: string | null = null): Promise<{ names: string[]; cannot: string[] }> {
  const rows = await found(db, userId, names);
  const ok = (r: Found) => mayMention({ self: r.id === userId, blocked: r.blocked, repliedTo: r.id === replyTo, keepUpEitherWay: r.keep });
  return { names: rows.filter(ok).map((r) => r.username.toLowerCase()), cannot: rows.filter((r) => !ok(r)).map((r) => r.username.toLowerCase()) };
}

/** The handles asked about: at most 20, as usernames. */
export function askedNames(input: unknown): string[] {
  const asked = Array.isArray(input) ? input.filter((n): n is string => typeof n === 'string').slice(0, 20) : [];
  return [...new Set(asked.map((n) => n.toLowerCase().replace(/^@/, '')).filter((n) => /^[a-z0-9._]{2,30}$/.test(n)))];
}
