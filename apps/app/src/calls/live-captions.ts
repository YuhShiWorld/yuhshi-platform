import { useEffect, useRef, useState, type RefObject } from 'react';
import { Platform } from 'react-native';
import { calls } from '@yuhshi/registers/calls';

/**
 * Live captions in calls (Language Bridge, W9; registers/calls.v1.json liveCaptions): each phone turns its own person's
 * speech into words on the phone itself and sends only the words, straight to the other phone over the call's own
 * channel. The other phone shows them, translated into its person's language on the phone where it can. Nothing is sent
 * to YuhShi's servers or anyone else, nothing is kept, and a phone that can't do the speech on the device says so.
 */
const C = calls.liveCaptions;

type Recognition = {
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

const recognitionClass = (): RecognitionClass | null => {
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

/** One line of their words as this phone shows it. */
export type TheirLine = { text: string; translated: boolean; original: string; lang: string; at: number };
export type CaptionState = 'off' | 'starting' | 'on' | 'no-speech' | 'no-mic';

/** A caption line as it travels between the two phones: only words, never sound. */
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

/**
 * The captions of one call. `channel` is the call's caption channel (made with the connection, before the offer);
 * `on` is the person's choice; `micOn` stops their own words while their microphone is off.
 */
export function useLiveCaptions(channel: RefObject<RTCDataChannel | null>, o: { on: boolean; micOn: boolean; myLang: string; preview?: { text: string; lang: string } | null }) {
  const [state, setState] = useState<CaptionState>('off');
  const [theirs, setTheirs] = useState<TheirLine | null>(null);
  const [mine, setMine] = useState<string>('');
  const translate = useRef<{ from: string; fn: ((t: string) => Promise<string>) | null } | null>(null);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Their words: shown at once in their own language, then replaced by the translation when the phone has one.
  const show = async (text: string, lang: string) => {
    if (clearTimer.current) clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setTheirs(null), C.lineSeconds * 1000);
    const same = base(lang) === base(o.myLang);
    setTheirs({ text, translated: same, original: text, lang, at: Date.now() });
    if (same) return;
    if (!translate.current || translate.current.from !== lang) translate.current = { from: lang, fn: await translatorOnDevice(lang, o.myLang) };
    const fn = translate.current.fn;
    if (!fn) return;
    try {
      const out = await fn(text);
      setTheirs((cur) => (cur && cur.original === text ? { ...cur, text: out, translated: true } : cur));
    } catch {
      /* Shown in their own words. */
    }
  };

  useEffect(() => {
    if (!o.on) return;
    if (o.preview) {
      void show(o.preview.text, o.preview.lang);
      return;
    }
    const ch = channel.current;
    if (!ch) return;
    const onMessage = (e: MessageEvent) => {
      const m = readCaption(e.data);
      if (m) void show(m.text, m.lang);
    };
    ch.addEventListener('message', onMessage);
    return () => ch.removeEventListener('message', onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.on, o.myLang, channel.current, o.preview?.text]);

  // Your words: heard on this phone only, sent as words to theirs.
  useEffect(() => {
    if (!o.on) {
      setState('off');
      setMine('');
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
        const ch = channel.current;
        if (ch?.readyState === 'open') ch.send(captionMessage(text, o.myLang, r.isFinal));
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
  }, [o.on, o.micOn, o.myLang, channel, !!o.preview]);

  useEffect(() => () => {
    if (clearTimer.current) clearTimeout(clearTimer.current);
  }, []);

  return { state, theirs: o.on ? theirs : null, mine: o.on ? mine : '' };
}
