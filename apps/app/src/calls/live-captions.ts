import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { calls } from '@yuhshi/registers/calls';

/**
 * Live captions in calls (Language Bridge, W9; registers/calls.v1.json liveCaptions): each phone turns its own person's
 * speech into words on the phone itself and sends only the words: straight to the other phone in two-person calls, and
 * through the room's own server to everyone in G-YuhGo, event and YuhSpace rooms (never kept there). Each phone shows
 * them translated into its person's language where it can. A phone that can't do the speech on the device says so.
 */
const C = calls.liveCaptions;

export type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
};
type RecognitionClass = (new () => Recognition) & {
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string>;
  install?: (o: { langs: string[]; processLocally: boolean }) => Promise<boolean>;
};
type TranslatorApi = {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
  create(o: { sourceLanguage: string; targetLanguage: string }): Promise<{ translate(text: string): Promise<string> }>;
};

export const recognitionClass = (): RecognitionClass | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
const translatorApi = (): TranslatorApi | null => (typeof globalThis !== 'undefined' ? ((globalThis as unknown as { Translator?: TranslatorApi }).Translator ?? null) : null);
const base = (lang: string) => lang.split('-')[0]!;

/** Whether this phone can turn its person's speech into words on the phone itself (never on a server). */
export async function speechOnDevice(lang: string): Promise<boolean> {
  const R = recognitionClass();
  if (!R?.available) return false;
  // Browsers driven by test tools (the screen checks) crash when asked for on-device speech; they get the honest note.
  if (typeof navigator !== 'undefined' && (navigator as { webdriver?: boolean }).webdriver) return false;
  try {
    const state = await R.available({ langs: [lang], processLocally: true });
    if (state === 'available') return true;
    if ((state === 'downloadable' || state === 'downloading') && R.install) return await R.install({ langs: [lang], processLocally: true });
    return false;
  } catch {
    return false;
  }
}

/** A translator into the person's language on the phone, or null when the phone has none for this pair. */
export async function translatorOnDevice(from: string, to: string): Promise<((text: string) => Promise<string>) | null> {
  if (base(from) === base(to)) return (t) => Promise.resolve(t);
  const T = translatorApi();
  if (!T) return null;
  try {
    const pair = { sourceLanguage: base(from), targetLanguage: base(to) };
    if ((await T.availability(pair)) === 'unavailable') return null;
    const t = await T.create(pair);
    return (text) => t.translate(text);
  } catch {
    return null;
  }
}

/** One line of someone's words as this phone shows it; `from` is who said it (their id in the call). */
export type TheirLine = { text: string; translated: boolean; original: string; lang: string; at: number; from: string };
export type CaptionState = 'off' | 'starting' | 'on' | 'no-speech' | 'no-mic' | 'listening';

/**
 * How caption words travel in one call: straight between two phones (YuhHop, YuhGo) or through the call's own room
 * (G-YuhGo, event and YuhSpace rooms). Only words, never sound.
 */
export type CaptionLink = { send(raw: string): void; listen(fn: (raw: string, from: string) => void): () => void };

/** The two-person call's caption channel, made before the offer. */
export function channelLink(ch: RTCDataChannel | null, other: string): CaptionLink | null {
  if (!ch) return null;
  return {
    send: (raw) => {
      if (ch.readyState === 'open') ch.send(raw);
    },
    listen: (fn) => {
      const on = (e: MessageEvent) => fn(String(e.data), other);
      ch.addEventListener('message', on);
      return () => ch.removeEventListener('message', on);
    },
  };
}

type RoomLike = {
  localParticipant: { publishData(data: Uint8Array, o: { reliable: boolean; topic: string }): Promise<void> };
  on(ev: string, fn: (...a: unknown[]) => void): unknown;
  off(ev: string, fn: (...a: unknown[]) => void): unknown;
};
/** A group room's caption words: data messages on their own topic, to everyone in the room. */
export function roomLink(room: RoomLike | null, dataReceived: string, /** Another kind of small message has a topic of its own (mini apps shown to everyone). */ topic: string = C.topic): CaptionLink | null {
  if (!room) return null;
  return {
    send: (raw) => void room.localParticipant.publishData(new TextEncoder().encode(raw), { reliable: true, topic }).catch(() => undefined),
    listen: (fn) => {
      const on = (...a: unknown[]) => {
        const [payload, participant, , t] = a as [Uint8Array, { identity?: string } | undefined, unknown, string | undefined];
        if (t !== topic || !participant?.identity) return;
        fn(new TextDecoder().decode(payload), participant.identity);
      };
      room.on(dataReceived, on);
      return () => void room.off(dataReceived, on);
    },
  };
}

/** A caption line as it travels between phones: only words, never sound. */
export function captionMessage(text: string, lang: string, final: boolean): string {
  return JSON.stringify({ v: 1, text: text.slice(-C.maxChars), lang, final });
}
export function readCaption(raw: unknown): { text: string; lang: string; final: boolean } | null {
  if (typeof raw !== 'string' || raw.length > C.maxChars * 4) return null;
  try {
    const m = JSON.parse(raw) as { v?: number; text?: unknown; lang?: unknown; final?: unknown };
    if (m.v !== 1 || typeof m.text !== 'string' || typeof m.lang !== 'string') return null;
    return { text: m.text.slice(-C.maxChars), lang: m.lang.slice(0, 16), final: m.final === true };
  } catch {
    return null;
  }
}

/** The newest lines, one per speaker, most recent first and at most `max`. */
export function latestLines(lines: readonly TheirLine[], line: TheirLine, max: number): TheirLine[] {
  return [line, ...lines.filter((l) => l.from !== line.from)].slice(0, max);
}

/**
 * The captions of one call. `link` is how its words travel; `on` is the person's choice; `micOn` stops their own words
 * while their microphone is off; `speak` is false where the person is only listening (the audience of an event room,
 * who is never heard), so nothing of theirs is captioned. Group calls show the newest line of up to `groupLines` people.
 */
export function useLiveCaptions(link: CaptionLink | null, o: { on: boolean; micOn: boolean; myLang: string; speak?: boolean; lines?: number; preview?: { text: string; lang: string; from?: string } | null }) {
  const [state, setState] = useState<CaptionState>('off');
  const [lines, setLines] = useState<TheirLine[]>([]);
  const max = o.lines ?? 1;
  const [mine, setMine] = useState<string>('');
  // One translator per language on this phone, made once.
  const translators = useRef(new Map<string, Promise<((t: string) => Promise<string>) | null>>());
  const translatorFor = (lang: string) => {
    let t = translators.current.get(lang);
    if (!t) translators.current.set(lang, (t = translatorOnDevice(lang, o.myLang)));
    return t;
  };
  // Each line leaves a few seconds after the person stops speaking.
  const tidy = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    tidy.current = setInterval(() => setLines((ls) => (ls.some((l) => Date.now() - l.at > C.lineSeconds * 1000) ? ls.filter((l) => Date.now() - l.at <= C.lineSeconds * 1000) : ls)), 1000);
    return () => {
      if (tidy.current) clearInterval(tidy.current);
    };
  }, []);

  // Their words: shown at once in their own language, then replaced by the translation when the phone has one.
  const show = async (text: string, lang: string, from: string) => {
    const same = base(lang) === base(o.myLang);
    setLines((ls) => latestLines(ls, { text, translated: same, original: text, lang, at: Date.now(), from }, max));
    if (same) return;
    const fn = await translatorFor(lang);
    if (!fn) return;
    try {
      const out = await fn(text);
      setLines((ls) => ls.map((l) => (l.from === from && l.original === text ? { ...l, text: out, translated: true } : l)));
    } catch {
      /* Shown in their own words. */
    }
  };

  useEffect(() => {
    if (!o.on) return;
    if (o.preview) {
      void show(o.preview.text, o.preview.lang, o.preview.from ?? 'them');
      return;
    }
    if (!link) return;
    return link.listen((raw, from) => {
      const m = readCaption(raw);
      if (m) void show(m.text, m.lang, from);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.on, o.myLang, link, o.preview?.text]);

  // Your words: heard on this phone only, sent as words to theirs.
  useEffect(() => {
    if (!o.on) {
      setState('off');
      setMine('');
      return;
    }
    if (o.speak === false) {
      setState('listening');
      return;
    }
    if (!o.micOn) {
      setState('no-mic');
      return;
    }
    // The preview has nobody to talk to: only their stand-in words show.
    if (o.preview) {
      setState('on');
      return;
    }
    let live = true;
    let rec: Recognition | null = null;
    let restart: ReturnType<typeof setTimeout> | undefined;
    setState('starting');
    void (async () => {
      if (!(await speechOnDevice(o.myLang))) return live && setState('no-speech');
      const R = recognitionClass();
      if (!R || !live) return;
      rec = new R();
      rec.lang = o.myLang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.processLocally = true;
      rec.onresult = (e) => {
        const r = e.results[e.results.length - 1];
        if (!r) return;
        const text = r[0].transcript.trim();
        if (!text) return;
        setMine(text);
        link?.send(captionMessage(text, o.myLang, r.isFinal));
      };
      // Speech on the phone stops after a pause; it starts again until the call or the captions end, a moment later
      // and at most a few times a minute, so a phone that keeps failing never spins.
      let restarts: number[] = [];
      rec.onend = () => {
        if (!live) return;
        const now = Date.now();
        restarts = restarts.filter((t) => now - t < 60_000);
        if (restarts.length >= C.restartsPerMinute) {
          live = false;
          return setState('no-speech');
        }
        restarts.push(now);
        restart = setTimeout(() => {
          try {
            if (live) rec?.start();
          } catch {
            /* Already starting. */
          }
        }, C.restartMs);
      };
      rec.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        live = false;
        setState('no-speech');
      };
      try {
        rec.start();
        setState('on');
      } catch {
        setState('no-speech');
      }
    })();
    return () => {
      live = false;
      if (restart) clearTimeout(restart);
      try {
        rec?.stop();
      } catch {
        /* Stopped. */
      }
    };
  }, [o.on, o.micOn, o.myLang, link, o.speak, !!o.preview]);

  return { state, lines: o.on ? lines : [], theirs: o.on ? (lines[0] ?? null) : null, mine: o.on ? mine : '' };
}
