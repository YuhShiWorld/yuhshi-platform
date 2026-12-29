/**
 * Speaking instead of typing (rule "speak"; registers/speak.v1.json): the device's own speech recognition, on the device
 * only, the same way live captions do it. Nothing said leaves the device, and no sound is kept. Browsers that can only
 * send speech to a server, and devices without the language, get no microphone.
 */
import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { speak as S } from '@yuhshi/registers/speak';
import type { SpeakEnd, SpeakWays } from '@yuhshi/ui';
import { recognitionClass, type Recognition } from './calls/live-captions';
import { useHeldGroup, useHeldHop, useHeldRoom } from './calls/held';
import { useApp } from './context';
import { mayStart } from './permissions';
import { stopReading } from './read-aloud';

type On = { onOn: () => void; onWords: (said: string) => void; onEnd: (how: SpeakEnd) => void };

/** ready: works now. fetch: the language is fetched to the device at the first tap. no: not on this device. */
export async function speakState(lang: string): Promise<'ready' | 'fetch' | 'no'> {
  const R = recognitionClass();
  if (!R?.available) return 'no';
  // Browsers driven by test tools crash when asked for on-device speech (see live-captions.ts).
  if (typeof navigator !== 'undefined' && (navigator as { webdriver?: boolean }).webdriver) return 'no';
  try {
    const is = await R.available({ langs: [lang], processLocally: true });
    return is === 'available' ? 'ready' : (is === 'downloadable' || is === 'downloading') && R.install ? 'fetch' : 'no';
  } catch {
    return 'no';
  }
}

let stopNow: (() => void) | null = null;
/** Quick hide, another screen or leaving YuhShi: the microphone goes off at once and what was said so far stays. */
export const stopSpeaking = (): void => stopNow?.();

/** One at a time in the whole app. Everything heard so far is given each time, so a word corrected by the device is corrected in the box. */
export function startSpeaking(lang: string, on: On): () => void {
  stopNow?.();
  let live = true;
  let heard = false;
  let rec: Recognition | null = null;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const end = (how: SpeakEnd | null) => {
    if (!live) return;
    live = false;
    if (quiet) clearTimeout(quiet);
    if (stopNow === stopHere) stopNow = null;
    try {
      rec?.stop();
    } catch {
      /* Stopped. */
    }
    if (how) on.onEnd(how);
  };
  const stopHere = () => end('done');
  stopNow = stopHere;
  // A pause ends it by itself, so the microphone never stays on forgotten.
  const waitForWords = () => {
    if (quiet) clearTimeout(quiet);
    quiet = setTimeout(() => end(heard ? 'done' : 'unheard'), S.quietSeconds * 1000);
  };
  void (async () => {
    stopReading();
    if (!(await mayStart('speak'))) return end('no');
    if (!live) return;
    const R = recognitionClass();
    const is = await speakState(lang);
    if (!live) return;
    if (!R || is === 'no') return end('cannot');
    try {
      if (is === 'fetch' && !(await R.install!({ langs: [lang], processLocally: true }))) return end('cannot');
      if (!live) return;
      rec = new R();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.processLocally = true;
      rec.onresult = (e) => {
        if (!live) return;
        const said = Array.from({ length: e.results.length }, (_, i) => e.results[i]![0].transcript.trim()).filter(Boolean).join(' ');
        if (!said) return;
        heard = true;
        on.onWords(said);
        waitForWords();
      };
      rec.onend = () => end(heard ? 'done' : 'unheard');
      rec.onerror = (e) => end(e.error === 'no-speech' ? 'unheard' : e.error === 'aborted' ? 'done' : e.error === 'not-allowed' ? 'no' : 'cannot');
      rec.start();
      on.onOn();
      waitForWords();
    } catch {
      end('cannot');
    }
  })();
  return () => end(null);
}

/** What the shared boxes need, or null where there is no microphone: this device can't, or a call has it. */
export function useSpeakWays(): SpeakWays | null {
  const { w, hidden } = useApp();
  const lang = w.lang;
  const [can, setCan] = useState(false);
  const inCall = [useHeldHop(), useHeldRoom(), useHeldGroup()].some(Boolean);
  useEffect(() => {
    let live = true;
    void speakState(lang).then((is) => live && setCan(is !== 'no'));
    return () => { live = false; };
  }, [lang]);
  useEffect(() => { if (hidden) stopSpeaking(); }, [hidden]);
  useEffect(() => {
    const s = AppState.addEventListener('change', (now) => now === 'background' && stopSpeaking());
    return () => s.remove();
  }, []);
  return useMemo(() => (!can || inCall ? null : {
    speak: w.t('speak.speak'), stop: w.t('speak.stop'), starting: w.t('speak.starting'), listening: w.t('speak.listening'), unheard: w.t('speak.unheard'), cannot: w.t('speak.cannot'),
    start: (on) => startSpeaking(lang, on),
  }), [can, inCall, lang, w]);
}
