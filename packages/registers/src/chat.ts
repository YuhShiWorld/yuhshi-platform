// YuhChat and the YuhYarn replies (registers/chat.v1.json; build session M1): who can write, the limits, the quick
// reactions and the Ask stickers. The app and the server read the same rules here.
import chatRegister from '../../../registers/chat.v1.json';

export const chat = chatRegister;
export type YarnReplyWho = 'keepups' | 'chosen' | 'nobody';
export type AskKind = 'question' | 'poll' | 'word';
export interface Ask {
  kind: AskKind;
  question: string;
  options: string[];
}

/** The 8 quick reactions for a YuhYarn: YuhShi's stickers, then the flag of the creator's country when it is known. */
export function quickReactions(country: string | null | undefined): Array<{ kind: 'sticker' | 'flag'; id: string }> {
  const stickers = chat.quickReactions.stickers.map((id) => ({ kind: 'sticker' as const, id }));
  return country && /^[A-Z]{2}$/.test(country) ? [...stickers, { kind: 'flag' as const, id: country }] : stickers;
}

const tidy = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** An Ask sticker checked: one of the three kinds, words within the limits, and different options for a poll. */
export function cleanAsk(raw: unknown): { ok: true; ask: Ask } | { ok: false; reason: 'kind' | 'question' | 'options' } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const kind = b.kind as AskKind;
  if (!(chat.asks.kinds as string[]).includes(kind)) return { ok: false, reason: 'kind' };
  const question = tidy(b.question);
  if (!question || [...question].length > chat.asks.questionMaxChars) return { ok: false, reason: 'question' };
  if (kind !== 'poll') return { ok: true, ask: { kind, question, options: [] } };
  const options = Array.isArray(b.options) ? b.options.map(tidy).filter(Boolean) : [];
  const different = new Set(options.map((o) => o.toLowerCase())).size === options.length;
  if (options.length < chat.asks.optionsMin || options.length > chat.asks.optionsMax || !different || options.some((o) => [...o].length > chat.asks.optionMaxChars)) return { ok: false, reason: 'options' };
  return { ok: true, ask: { kind, question, options } };
}

/** Message signs (signs in the register): how far your message has come. Waiting and Not sent are known only on your phone. */
export type SignState = 'waiting' | 'sent' | 'received' | 'read' | 'failed';
export type ChatDoing = 'writing' | 'sticker' | 'photo' | 'video';
export const isDoing = (v: unknown): v is ChatDoing => (chat.signs.doing as string[]).includes(v as string);
/** Read shows only when both people share it; otherwise a message that was read stops at Received. */
export function signOf(m: { received_at: unknown; seen_at: unknown; read_shared: boolean }, bothShareRead: boolean): SignState {
  return m.seen_at && m.read_shared && bothShareRead ? 'read' : m.received_at || m.seen_at ? 'received' : 'sent';
}

/** The moment of a reply, "0:07": whole seconds, never beyond the video. */
export function momentOf(at: unknown, seconds: number | null): number | null {
  const n = Number(at);
  if (at === null || at === undefined || !Number.isFinite(n) || n < 0) return null;
  const whole = Math.floor(n);
  return seconds !== null && whole > seconds ? Math.floor(seconds) : whole;
}
