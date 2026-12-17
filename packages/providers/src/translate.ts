/**
 * Typed-text translation (B23): what people type (YuhComments, later chat) shown in the reader's language on request,
 * "See in English" under a comment written in another language. Behind this interface so the engine can be swapped per
 * country (Master Blueprint L4). Without one configured, the server answers that translation isn't available and the
 * app shows no "See in …" link: nothing is ever sent anywhere else. The engine is chosen by the owner with the Google
 * Cloud setup; tests and the preview use `testTranslator`.
 */
export interface TextTranslator {
  /** Which language the words are in (BCP-47 short code, e.g. "fr"), or null when it can't tell. */
  detect(words: string): Promise<string | null>;
  /** The words in `to`. Handles (@username), links and emoji are kept as written. */
  translate(words: string, from: string | null, to: string): Promise<string>;
}

/** For tests and the preview: words in French ("Bonjour …") are detected as fr; a translation is marked "[to] …". */
export function testTranslator(): TextTranslator {
  return {
    async detect(words) {
      if (/\b(bonjour|merci|très|c'est|j'adore)\b/i.test(words)) return 'fr';
      if (/[\u0600-\u06FF]/.test(words)) return 'ar';
      return 'en';
    },
    async translate(words, _from, to) {
      return `[${to}] ${words}`;
    },
  };
}
