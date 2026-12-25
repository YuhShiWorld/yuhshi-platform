/** Which of YuhShi's own Noto styles a reader needs (build.mjs makes them from registers/scripts.v1.json). */
import languages from '../../../registers/languages.v1.json';
import scripts from '../../../registers/scripts.v1.json';

const scriptOf = new Map(languages.languages.map((l) => [l.code.toLowerCase(), l.script as keyof typeof scripts.scripts]));

/** The script a language is written in, or undefined for one that isn't on the list. */
export function scriptFor(lang: string): keyof typeof scripts.scripts | undefined {
  const code = lang.toLowerCase();
  return scriptOf.get(code) ?? scriptOf.get(code.split('-')[0]!);
}
/** The style files for the languages someone reads. Noto Sans is always there, for the letters Figtree lacks. */
export function fontStyles(languagesRead: readonly string[]): string[] {
  const own = languagesRead.map(scriptFor).filter((s) => s !== undefined).filter((s) => !['Figtree', 'Noto Sans'].includes(scripts.scripts[s].font));
  return ['latin', ...new Set(own)].map((s) => `/fonts/${s}.css`);
}
/** Scripts many phones and computers have no font for at all, so their words would be empty boxes. */
const OFTEN_MISSING: readonly string[] = ['tibetan', 'tifinagh', 'thaana'];
/** On YuhShi Lite and with Data Saver: the device's own fonts, and only a script it probably can't draw is fetched. */
export function lightFontStyles(languagesRead: readonly string[]): string[] {
  return fontStyles(languagesRead).filter((f) => OFTEN_MISSING.some((s) => f === `/fonts/${s}.css`));
}
/** The order fonts are tried in for a language: its own first, so its way of drawing a Han sign wins. */
export function fontFor(lang: string): string | null {
  const s = scriptFor(lang);
  const font = s && scripts.scripts[s].font;
  return !font || font === 'Figtree' ? null : font;
}
