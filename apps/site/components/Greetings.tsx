'use client';
import { useEffect, useRef, useState } from 'react';
import styles from './home.module.css';

export type Greeting = { lang: string; dir: 'ltr' | 'rtl'; name: string; words: readonly string[] };
type Icons = Record<'hear' | 'pause' | 'play' | 'back', { __html: string }>;
const PARTS = ['Good morning', 'Good afternoon', 'Good evening', 'Good night'] as const;
/** The part of the day on this device; the same four as YuhWorld today (registers/culture-notes.v1.json greetings). */
const partNow = () => { const h = new Date().getHours(); return h >= 5 && h < 12 ? 0 : h >= 12 && h < 17 ? 1 : h >= 17 && h < 22 ? 2 : 3; };
const STAY = 4000;

/**
 * How people greet each other, one card at a time: swiped on touch screens, with buttons for a mouse and arrow keys. It
 * moves on by itself only while it is on the screen, until someone touches it or pauses it, and never with reduced motion.
 */
export function Greetings({ greetings, icons }: { greetings: Greeting[]; icons: Icons }) {
  const list = useRef<HTMLUListElement>(null);
  /** There and back again, so the row never runs all the way home. */
  const way = useRef(1);
  const [part, setPart] = useState(0);
  const [at, setAt] = useState(0);
  const [moves, setMoves] = useState<'never' | 'yes' | 'paused'>('never');
  const [seen, setSeen] = useState(false);
  const [voices, setVoices] = useState<readonly string[]>([]);
  useEffect(() => {
    setPart(partNow());
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setMoves('yes');
    const el = list.current;
    // From the middle, with a neighbour on each side. Nothing has been seen yet, so it simply stands there.
    const middle = el?.children[Math.floor(greetings.length / 2)];
    if (el && middle) {
      const by = middle.getBoundingClientRect(), box = el.getBoundingClientRect();
      el.scrollBy({ left: by.left + by.width / 2 - box.left - box.width / 2, behavior: 'instant' });
    }
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const eye = new IntersectionObserver((s) => setSeen(s[0]!.isIntersecting), { threshold: 0.6 });
    eye.observe(el);
    return () => eye.disconnect();
  }, [greetings.length]);
  // Hear it shows only where this device has a voice for the language: never the wrong voice.
  useEffect(() => {
    const s = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    if (!s) return;
    const look = () => setVoices(s.getVoices().map((v) => v.lang.toLowerCase().split(/[-_]/)[0]!));
    look();
    s.addEventListener?.('voiceschanged', look);
    return () => { s.removeEventListener?.('voiceschanged', look); s.cancel(); };
  }, []);
  const go = (to: number) => {
    const el = list.current;
    const card = el?.children[(to + greetings.length) % greetings.length] as HTMLElement | undefined;
    if (!el || !card) return;
    // Only the row moves, never the page.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const by = card.getBoundingClientRect(), box = el.getBoundingClientRect();
    el.scrollBy({ left: by.left + by.width / 2 - box.left - box.width / 2, behavior: still ? 'auto' : 'smooth' });
  };
  useEffect(() => {
    if (moves !== 'yes' || !seen) return;
    const t = setTimeout(() => {
      if (at + way.current < 0 || at + way.current >= greetings.length) way.current *= -1;
      go(at + way.current);
    }, STAY);
    return () => clearTimeout(t);
  });
  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    const box = el.getBoundingClientRect(), mid = box.left + box.width / 2;
    let best = 0, far = Infinity;
    [...el.children].forEach((c, i) => { const r = c.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - mid); if (d < far) { far = d; best = i; } });
    setAt(best);
  };
  const mine = () => setMoves((m) => (m === 'yes' ? 'paused' : m));
  const step = (by: number) => { mine(); go(at + by); };
  const say = (g: Greeting) => {
    mine();
    const u = new SpeechSynthesisUtterance(g.words[part]);
    u.lang = g.lang;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  };
  return (
    <div className={styles.slider} role="group" aria-label="Greetings">
      <ul ref={list} data-part="scroll-row" className={styles.cards} tabIndex={0} aria-label={`${PARTS[part]} in ${greetings.length} languages`} onScroll={onScroll} onPointerDown={mine} onWheel={(e) => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) mine(); }} onFocus={(e) => { if (e.target.matches(':focus-visible')) mine(); }} onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'; step((e.key === 'ArrowRight') === rtl ? -1 : 1); } }}>
        {greetings.map((g, i) => (
          <li key={g.lang} data-on={i === at || undefined}>
            <p className={styles.greeting} lang={g.lang} dir={g.dir}>{g.words[part]}</p>
            <p>{PARTS[part]} in {g.name}</p>
            {voices.includes(g.lang) ? <button type="button" onClick={() => say(g)} aria-label={`Hear it in ${g.name}`}><span aria-hidden="true" dangerouslySetInnerHTML={icons.hear} />Hear it</button> : null}
          </li>
        ))}
      </ul>
      <div className={styles.moves} data-needs-script>
        <button type="button" className={styles.step} onClick={() => step(-1)} aria-label="Previous greeting"><span aria-hidden="true" dangerouslySetInnerHTML={icons.back} /></button>
        {moves === 'never' ? null : <button type="button" onClick={() => setMoves(moves === 'yes' ? 'paused' : 'yes')} aria-label={moves === 'yes' ? 'Pause the greetings' : 'Play the greetings'}><span aria-hidden="true" dangerouslySetInnerHTML={moves === 'yes' ? icons.pause : icons.play} /></button>}
        <button type="button" className={`${styles.step} ${styles.next}`} onClick={() => step(1)} aria-label="Next greeting"><span aria-hidden="true" dangerouslySetInnerHTML={icons.back} /></button>
      </div>
    </div>
  );
}
