'use client';

import { useEffect, useState } from 'react';

/**
 * Listen (YuhBlog reading tools, registers/blog.v1.json reading.listen): the post read aloud by this device's own voices
 * in the post's language, at 0.75× to 2×. Nothing is sent anywhere and nothing about the reader is kept. Where the
 * browser has no voice for that language, the button says so instead of reading in the wrong voice. YuhShi's own server
 * voices replace the device's when they exist (automation.waitsFor read-aloud).
 */
export function Listen({ text, lang, speeds }: { text: string; lang: string; speeds: readonly number[] }) {
  const [can, setCan] = useState<'yes' | 'no' | 'unknown'>('unknown');
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return setCan('no');
    const check = () => {
      const voices = window.speechSynthesis.getVoices();
      // Some browsers list their voices only after a moment; until then a voice is assumed.
      setCan(!voices.length || voices.some((v) => v.lang.toLowerCase().startsWith(lang.toLowerCase())) ? 'yes' : 'no');
    };
    check();
    window.speechSynthesis.addEventListener?.('voiceschanged', check);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', check);
      window.speechSynthesis.cancel();
    };
  }, [lang]);
  const toggle = () => {
    const s = window.speechSynthesis;
    if (playing) {
      s.cancel();
      return setPlaying(false);
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = rate;
    u.onend = () => setPlaying(false);
    u.onerror = () => setPlaying(false);
    s.cancel();
    s.speak(u);
    setPlaying(true);
  };
  if (can === 'no') return <p className="note" data-part="listen">Listening isn’t available in this browser for this language.</p>;
  return (
    <div className="blog-listen" data-part="listen" role="group" aria-label="Listen to this post">
      <button type="button" onClick={toggle} aria-pressed={playing} data-testid="blog-listen">
        {playing ? 'Stop listening' : 'Listen'}
      </button>
      <label>
        Speed{' '}
        <select value={rate} onChange={(e) => setRate(Number(e.target.value))} data-testid="blog-listen-speed" disabled={playing}>
          {speeds.map((x) => (
            <option key={x} value={x}>{`${x}×`}</option>
          ))}
        </select>
      </label>
    </div>
  );
}
