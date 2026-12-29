/** What a button still needs, worded once for every form in the app (rule "before-sending"; `needs` on `Button`). */
import type { Words } from '@yuhshi/i18n';
import type { Need } from '@yuhshi/ui';

type W = Pick<Words, 't' | 'number'>;
/** Which box: its name as people read it and its test name. */
type Box = { label?: string; field?: string };
const upper = (words: string) => words.charAt(0).toLocaleUpperCase() + words.slice(1);
const say = (w: W, box: Box, ok: boolean, words: string): Need => ({ ok, words: box.label ? w.t('need.of', { label: box.label, words }) : upper(words), ...(box.label ? { label: box.label, short: upper(words) } : {}), ...(box.field ? { field: box.field } : {}) });

/** Words to write, at least `min` letters as people count them. */
export const needWords = (w: W, text: string | null | undefined, box: Box = {}, min = 1): Need => say(w, box, [...(text ?? '').trim()].length >= min, min > 1 ? w.t('need.letters', { n: w.number(min) }) : w.t('need.write'));
/** One to choose from a list. */
export const needChoice = (w: W, value: unknown, box: Box = {}): Need => say(w, box, value !== null && value !== undefined && value !== '' && value !== false && value !== 0, w.t('need.choose'));
/** A box to tick. */
export const needTick = (w: W, on: unknown, box: Box = {}): Need => say(w, box, on === true, w.t('need.tick'));
/** Something only the server can do. */
export const needOnline = (w: W, connection: string): Need => ({ ok: connection !== 'offline', words: w.t('need.online') });
/** A change to save; nothing to send while everything is as it was. */
export const needChange = (w: W, changed: unknown): Need => ({ ok: !!changed, words: w.t('need.change') });
/** Anything else, in its own words; with a box, its name too. */
export const need = (ok: boolean, words: string, field?: string, label?: string): Need => ({ ok, words, ...(field ? { field } : {}), ...(label ? { label } : {}) });
