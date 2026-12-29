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
import { captionMessage, latestLines, readCaption, roomLink, speechOnDevice, translatorOnDevice, type TheirLine } from '../src/calls/live-captions';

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

  it('in rooms keeps the newest line of each speaker, newest first, up to the register count', () => {
    const at = (from: string, text: string): TheirLine => ({ text, original: text, translated: true, lang: 'en', at: Date.now(), from });
    let lines: TheirLine[] = [];
    lines = latestLines(lines, at('a', 'one'), calls.liveCaptions.groupLines);
    lines = latestLines(lines, at('b', 'two'), calls.liveCaptions.groupLines);
    lines = latestLines(lines, at('a', 'three'), calls.liveCaptions.groupLines);
    lines = latestLines(lines, at('c', 'four'), calls.liveCaptions.groupLines);
    expect(lines.map((l) => `${l.from}:${l.text}`)).toEqual(['c:four', 'a:three']);
  });

  it('in rooms sends words on their own topic and hears only that topic, with who said them', async () => {
    const sent: Array<{ data: Uint8Array; topic: string }> = [];
    const handlers: Array<(...a: unknown[]) => void> = [];
    const room = {
      localParticipant: { publishData: async (data: Uint8Array, o: { reliable: boolean; topic: string }) => void sent.push({ data, topic: o.topic }) },
      on: (_ev: string, fn: (...a: unknown[]) => void) => handlers.push(fn),
      off: (_ev: string, fn: (...a: unknown[]) => void) => handlers.splice(handlers.indexOf(fn), 1),
    };
    const link = roomLink(room, 'dataReceived')!;
    link.send(captionMessage('Hello', 'en', true));
    expect(sent[0]!.topic).toBe(calls.liveCaptions.topic);
    const heard: string[] = [];
    const stop = link.listen((raw, from) => heard.push(`${from}:${readCaption(raw)?.text}`));
    const bytes = new TextEncoder().encode(captionMessage('Bonjour', 'fr', true));
    handlers[0]!(bytes, { identity: 'usr_a' }, 0, calls.liveCaptions.topic);
    handlers[0]!(bytes, { identity: 'usr_b' }, 0, 'other-topic');
    expect(heard).toEqual(['usr_a:Bonjour']);
    stop();
    expect(handlers).toHaveLength(0);
  });

  it('G-YuhGo, event and YuhSpace rooms show captions; in event rooms only people on stage are captioned', () => {
    const group = src('src/calls/GroupStage.tsx');
    const event = src('src/calls/EventStage.tsx');
    for (const f of [group, event]) {
      expect(f).toMatch(/roomLink\(/);
      expect(f).toMatch(/<CallCaptions /);
      expect(f).toMatch(/testID="call-captions"/);
    }
    expect(event).toMatch(/speak: onStage/);
  });
});

describe('captions and names in a G-YuhGo', () => {
  it('sit over the pictures where there is room, and just low enough to leave every name in sight where there is not', async () => {
    const { captionTuck } = await import('../src/calls/GroupStage');
    const { tileLayout } = await import('../src/calls/tiles');
    // A phone at usual text: no picture gives up room.
    expect(captionTuck(4, 336, 440, 4, 26)).toBe(0);
    expect(captionTuck(4, 156, 164, 4, 0)).toBe(0);
    // A small phone at 200% text, one caption or two: the last row keeps its name line clear.
    for (const tall of [48, 66, 92]) {
      const t = captionTuck(4, 156, 164, 4, tall);
      const g = tileLayout(4, 156, 164 - t, 4);
      expect(t === Math.ceil(tall) + 4 || (!g.scroll && g.h + t - tall >= 20)).toBe(true);
    }
  });
  it('over the pictures, a notice is one short line and a name keeps its own direction', () => {
    const f = src('src/calls/CallCaptions.tsx');
    expect(f).toMatch(/numberOfLines=\{compact \? 1 : undefined\}/);
    expect(f).toMatch(/compact \? shortNote : note/);
    for (const k of ['call.captionsNoSpeechShort', 'call.captionsMicOffShort'] as const) {
      expect((en as Record<string, string>)[k]).toBeTruthy();
      expect((ar as Record<string, string>)[k]).toBeTruthy();
      expect((en as Record<string, string>)[k]!.length).toBeLessThan(48);
    }
    expect(src('src/calls/GroupStage.tsx')).toMatch(/dir: 'auto'/);
  });
});
