/**
 * Swap Games (registers/swap-games.v1.json; Master Blueprint L23): a YuhShi's own turns taken as a game. The share is the
 * clue and the try is the guess; the answer stays here until the other person has taken their try. Nothing is scored.
 */
import { randomInt } from 'node:crypto';
import type { Db } from '@yuhshi/db';
import { labelsForText } from '@yuhshi/scan';
import { answersOf, choicesFor, isThreeLines, playableIn, swapGame, swapGames as G } from '@yuhshi/registers/swap-games';
import type { AppContext } from './server';

type Turn = { exchangeId: string; length: string; userId: string; otherId: string | null; step: string; game: unknown; words: string; photo: string | null; voice: string | null; video: string | null; now: Date };
type Plan = { refused: string } | { guessed: boolean; save: (tx: Db) => Promise<void> };
export type SwapRound = { by: 'me' | 'them'; game: string; choices: string[] | null; answer: string | null; guess: string | null; tried: boolean };

const random = () => randomInt(1_000_000) / 1_000_000;
const offPlatform = (text: string) => labelsForText(text).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers');
const own = (v: unknown): string => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '');
const nothing: Plan = { guessed: false, save: async () => {} };

/** Reads the game part of a turn before the turn is kept; `save` runs once the turn itself is written. */
export async function planSwapGame(tx: Db, t: Turn): Promise<Plan> {
  if (t.game === undefined || t.game === null) return nothing;
  const sent = t.game as { id?: unknown; answer?: unknown; guess?: unknown };
  if (t.step === 'share') {
    const g = swapGame(sent.id);
    if (!g || !playableIn(t.length)) return { refused: 'This game is not known here.' };
    const missing = { video: !t.video && 'Add a video for this game first.', drawing: !t.photo && 'Draw something for this game first.', sound: !t.voice && 'Add a sound for this game first.', lines: !isThreeLines(t.words) && 'Write all three lines first.', words: !t.words && 'Describe the dish first.' }[g.clue];
    if (missing) return { refused: missing };
    const list = answersOf(g);
    const answer = own(sent.answer);
    if (g.answer === 'own' ? !answer || [...answer].length > G.own.maxChars : g.answer !== null && !list!.includes(answer)) return { refused: g.answer === 'own' ? `Name the dish in up to ${G.own.maxChars} letters.` : 'Choose the answer first.' };
    if (g.answer === 'own' && offPlatform(answer)) return { refused: 'A game can’t share phone numbers, addresses, other apps or payment details.' };
    const kept = g.answer === null ? null : answer;
    const choices = kept ? choicesFor(g, kept, random) : null;
    return { guessed: false, save: async (db) => void (await db.query('INSERT INTO swap_rounds (exchange_id, user_id, game, answer, choices, at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING', [t.exchangeId, t.userId, g.id, kept, choices, t.now.toISOString()])) };
  }
  const r = (await tx.query<{ game: string; choices: string[] | null; answer: string | null }>('SELECT game, choices, answer FROM swap_rounds WHERE exchange_id = $1 AND user_id = $2', [t.exchangeId, t.otherId]))[0];
  if (!r || r.answer === null) return nothing;
  const guess = own(sent.guess);
  if (!guess) return nothing;
  if (r.choices ? !r.choices.includes(guess) : [...guess].length > G.own.maxChars) return { refused: r.choices ? 'Choose one of the answers.' : `Keep your guess to ${G.own.maxChars} letters.` };
  if (!r.choices && offPlatform(guess)) return { refused: 'A game can’t share phone numbers, addresses, other apps or payment details.' };
  return { guessed: true, save: async (db) => void (await db.query('UPDATE swap_rounds SET guess = $3 WHERE exchange_id = $1 AND user_id = $2 AND guess IS NULL', [t.exchangeId, t.otherId, guess])) };
}

/** The games in one YuhShi as one of its two people may see them: another person's answer only after their own try. */
export async function swapRoundsFor(db: Db, exchangeId: string, userId: string): Promise<SwapRound[]> {
  const rows = await db.query<{ user_id: string; game: string; choices: string[] | null; answer: string | null; guess: string | null; tried: boolean }>(
    `SELECT r.user_id, r.game, r.choices, r.answer, r.guess, EXISTS (SELECT 1 FROM exchange_turns y WHERE y.exchange_id = r.exchange_id AND y.user_id <> r.user_id AND y.step = 'try') AS tried
       FROM swap_rounds r JOIN exchange_turns t ON t.exchange_id = r.exchange_id AND t.user_id = r.user_id AND t.step = 'share' AND t.removed_at IS NULL
      WHERE r.exchange_id = $1 ORDER BY r.at, r.user_id`,
    [exchangeId],
  );
  return rows.map((r) => ({ by: r.user_id === userId ? 'me' : 'them', game: r.game, choices: r.choices, answer: r.user_id === userId || r.tried ? r.answer : null, guess: r.guess, tried: r.tried }));
}

/** Every hour: a game goes with its turn's words, after 90 days unless both people keep the YuhShi (G9). */
export async function sweepSwapGames(ctx: AppContext): Promise<{ removed: number }> {
  const gone = await ctx.db.query(
    `DELETE FROM swap_rounds r USING exchange_turns t, exchanges x WHERE t.exchange_id = r.exchange_id AND t.user_id = r.user_id AND t.step = 'share' AND x.id = r.exchange_id
        AND t.delete_after <= $1 AND NOT (x.kept_by @> ARRAY[x.asker_id, x.partner_id]) RETURNING r.game`,
    [ctx.now().toISOString()],
  );
  return { removed: gone.length };
}
