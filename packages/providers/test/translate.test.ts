import { describe, expect, it } from 'vitest';
import { googleTranslator, protectForTranslation, unprotectTranslation } from '../src/translate';

describe('Google Cloud Translation (comment translation, owner 2026-12-17)', () => {
  it('keeps @usernames and links as written', () => {
    const html = protectForTranslation('Bonjour @kofi.b, voir https://yuhshi.com/@kofi.b & <3');
    expect(html).toBe('Bonjour <span translate="no">@kofi.b</span>, voir <span translate="no">https://yuhshi.com/@kofi.b</span> &amp; &lt;3');
    expect(unprotectTranslation('Hello <span translate="no">@kofi.b</span> &amp; &lt;3')).toBe('Hello @kofi.b & <3');
  });
  it('signs in with the service identity once and asks v3 for the language and the words', async () => {
    const calls: { url: string; body?: string; headers?: Record<string, string> }[] = [];
    const fetch = async (url: string, init?: { headers?: Record<string, string>; body?: string }) => {
      calls.push({ url, ...(init?.body ? { body: init.body } : {}), ...(init?.headers ? { headers: init.headers } : {}) });
      const json = url.includes('metadata') ? { access_token: 'tok', expires_in: 3600 } : url.endsWith(':detectLanguage') ? { languages: [{ languageCode: 'fr', confidence: 0.98 }] } : { translations: [{ translatedText: 'Hello <span translate="no">@kofi.b</span>' }] };
      return { ok: true, status: 200, json: async () => json };
    };
    const t = googleTranslator({ projectId: 'yuhshi-prod', fetch });
    expect(await t.detect('Bonjour @kofi.b')).toBe('fr');
    expect(await t.translate('Bonjour @kofi.b', 'fr', 'en')).toBe('Hello @kofi.b');
    expect(calls.filter((c) => c.url.includes('metadata'))).toHaveLength(1);
    expect(calls[2]!.url).toBe('https://translation.googleapis.com/v3/projects/yuhshi-prod/locations/global:translateText');
    expect(JSON.parse(calls[2]!.body!)).toMatchObject({ targetLanguageCode: 'en', sourceLanguageCode: 'fr', mimeType: 'text/html' });
    expect(calls[2]!.headers!.authorization).toBe('Bearer tok');
  });
});

describe('the writer\'s kept words (RATING creator choices)', () => {
  it('marks kept words, whole words only, as not to be translated', async () => {
    const { protectForTranslation, unprotectTranslation } = await import('../src/translate');
    const html = protectForTranslation('Ndolé at Mama Ngono, ndolés', ['Ndolé', 'Mama Ngono']);
    expect(html).toBe('<span translate="no">Ndolé</span> at <span translate="no">Mama Ngono</span>, ndolés');
    expect(unprotectTranslation(html)).toBe('Ndolé at Mama Ngono, ndolés');
  });
});
