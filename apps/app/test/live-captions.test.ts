/**
 * Live captions in calls (Language Bridge W9; registers/calls.v1.json liveCaptions): speech becomes words on each phone,
 * only words travel straight between the two phones over the call's own channel, translated on the phone where it can,
 * nothing kept and nothing sent to a server.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ar, en } from '@yuhshi/i18n';
import { calls } from '@yuhshi/registers/calls';
import { captionMessage, readCaption, speechOnDevice, translatorOnDevice } from '../src/calls/live-captions';

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('live captions in calls', () => {
  it('sends only words, cut to the register length, and reads back only well-formed lines', () => {
    const long = 'word '.repeat(100);
    const m = readCaption(captionMessage(long, 'fr', true))!;
    expect(m.text.length).toBeLessThanOrEqual(calls.liveCaptions.maxChars);
    expect(m).toMatchObject({ lang: 'fr', final: true });
    expect(readCaption('{"text": 5}')).toBeNull();
    expect(readCaption('not json')).toBeNull();
    expect(readCaption({ text: 'x' })).toBeNull();
  });

  it('never captions speech off the device: without on-device speech the phone says so', async () => {
    expect(await speechOnDevice('en')).toBe(false);
  });

  it('needs no translator for the same language, and has none where the phone offers none', async () => {
    const same = await translatorOnDevice('en-GB', 'en');
    expect(await same!('Hello')).toBe('Hello');
    expect(await translatorOnDevice('fr', 'en')).toBeNull();
  });

  it('the call makes its caption channel before the offer and never sends captions to YuhShi', () => {
    const now = src('src/screens/Now.tsx');
    expect(now.indexOf("createDataChannel('yuh-captions', { negotiated: true, id: 7 })")).toBeGreaterThan(0);
    expect(now.indexOf("createDataChannel('yuh-captions'")).toBeLessThan(now.indexOf('createOffer()'));
    const hook = src('src/calls/live-captions.ts');
    expect(hook).not.toMatch(/api\.(post|get|put)|fetch\(/);
    expect(hook).toMatch(/processLocally = true/);
  });

  it('has its words in every tested language', () => {
    for (const k of ['call.captions', 'call.captionsNoSpeech', 'call.captionsTranslated', 'call.captionsOwnWords'] as const) {
      expect(en[k]).toBeTruthy();
      expect((ar as Record<string, string>)[k]).toBeTruthy();
    }
  });
});
