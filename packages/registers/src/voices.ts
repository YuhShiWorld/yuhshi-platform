/** One word, fifty voices (registers/voices.v1.json): which words are being gathered. */
import register from '../../../registers/voices.v1.json';

export const voices = register;
export type VoiceWord = (typeof register.words)[number]['id'];
export const isVoiceWord = (id: unknown): id is VoiceWord => register.words.some((x) => x.id === id);
/** The words on the page: every one that is whole, and the next few that still gather voices. */
export function wordsShown(gathered: Readonly<Record<string, number>>): Array<{ id: VoiceWord; topic: string; whole: boolean }> {
  let open = 0;
  return register.words
    .map((x) => ({ ...x, whole: (gathered[x.id] ?? 0) >= register.most }))
    .filter((x) => x.whole || (gathered[x.id] ?? 0) >= register.playsFrom || open++ < register.openAtOnce);
}
