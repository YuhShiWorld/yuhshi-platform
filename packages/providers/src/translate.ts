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
  /** The words in `to`. Handles (@username), links, emoji and the writer's own kept words (`keep`) stay as written. */
  translate(words: string, from: string | null, to: string, keep?: readonly string[]): Promise<string>;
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
      // Kept words are left alone by construction: the whole text is kept and marked.
      return `[${to}] ${words}`;
    },
  };
}

type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescapeHtml = (s: string) => s.replace(/<\/?span[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
/** Words as HTML for the engine, with @usernames and links marked "do not translate", so they stay as written. */
export function protectForTranslation(words: string, keep: readonly string[] = []): string {
  let html = escapeHtml(words).replace(/(@[a-z0-9._]{2,30}|https?:\/\/\S+)/gi, '<span translate="no">$1</span>');
  // The writer's own kept words (names, brand words, songs; RATING creator choices), whole words only.
  for (const k of [...keep].filter(Boolean).sort((a, b) => b.length - a.length)) {
    const e = escapeHtml(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    html = html.replace(new RegExp(`(^|[^\\p{L}\\p{N}>])(${e})(?=$|[^\\p{L}\\p{N}<])`, 'gu'), '$1<span translate="no">$2</span>');
  }
  return html;
}
export function unprotectTranslation(html: string): string {
  return unescapeHtml(html);
}

/**
 * Google Cloud Translation (v3), the engine chosen with YuhShi's Google Cloud set-up (connector `google-cloud`, role
 * translation). It signs in as the service's own identity on Google Cloud (Cloud Run's metadata server): no key file.
 * Needs the Cloud Translation API switched on in the project and the role "Cloud Translation API User" for the service.
 */
export function googleTranslator(o: { projectId: string; fetch: Fetch; token?: () => Promise<string> }): TextTranslator {
  let cached: { token: string; until: number } | null = null;
  const token = o.token ?? (async () => {
    if (cached && cached.until > Date.now()) return cached.token;
    const r = await o.fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' } });
    if (!r.ok) throw new Error(`Google sign-in answered ${r.status}`);
    const t = (await r.json()) as { access_token: string; expires_in: number };
    cached = { token: t.access_token, until: Date.now() + Math.max(0, t.expires_in - 60) * 1000 };
    return t.access_token;
  });
  const base = `https://translation.googleapis.com/v3/projects/${encodeURIComponent(o.projectId)}/locations/global`;
  const call = async (path: string, body: unknown) => {
    const r = await o.fetch(`${base}:${path}`, { method: 'POST', headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`Cloud Translation answered ${r.status}`);
    return r.json();
  };
  return {
    async detect(words) {
      const j = (await call('detectLanguage', { content: words, mimeType: 'text/plain' })) as { languages?: { languageCode: string; confidence?: number }[] };
      const best = j.languages?.[0];
      return best && (best.confidence ?? 1) >= 0.5 ? best.languageCode.split('-')[0]! : null;
    },
    async translate(words, from, to, keep) {
      const j = (await call('translateText', { contents: [protectForTranslation(words, keep)], targetLanguageCode: to, ...(from ? { sourceLanguageCode: from } : {}), mimeType: 'text/html' })) as { translations?: { translatedText: string }[] };
      const out = j.translations?.[0]?.translatedText;
      if (typeof out !== 'string') throw new Error('Cloud Translation gave no words');
      return unprotectTranslation(out);
    },
  };
}
