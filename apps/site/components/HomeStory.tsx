import { countryName } from '@yuhshi/geo';
import { MAP_PLACES, middleOf, placeStampSvg } from '@yuhshi/registers/passport';
import map from '../../../registers/world-map.v1.json';
import styles from './home-story.module.css';
import { Reveal } from './Reveal';

/** One YuhShi from beginning to end. The two people and their words are made up, and the page says so. */
const TURNS = [
  { who: 'Ama', from: 'GH', does: 'shares', words: 'This is how we say welcome: Akwaaba.', me: true },
  { who: 'Rafael', from: 'BR', does: 'tries it', words: 'Akwaaba! I said it to my grandmother at the door. She said it back.', me: false },
  { who: 'Rafael', from: 'BR', does: 'shares', words: 'Our breakfast is pão de queijo, a warm little cheese bread.', me: false },
  { who: 'Ama', from: 'GH', does: 'tries it', words: 'I baked them with the cheese I could find. My brother ate four.', me: true },
] as const;
const stamp = (code: string) => placeStampSvg({ code, kind: 'cultural-exchange', inks: ['var(--yh-brand-text)'], size: 104, font: 'var(--font-figtree), sans-serif' });

export function YuhShiStory({ lang }: { lang: string }) {
  return (
    <section aria-labelledby="story-title" className="band">
      <h2 id="story-title">What a YuhShi looks like</h2>
      <p className="lead">An example. Ama lives in {countryName('GH', lang)}, Rafael in {countryName('BR', lang)}. They have never met.</p>
      <Reveal className={styles.story!}>
        <ol className={styles.turns}>
          {TURNS.map((t, i) => (
            <li key={i} className={t.me ? styles.me : styles.them} style={{ '--n': i } as React.CSSProperties}>
              <p className={styles.who}><strong>{t.who}</strong> {t.does}</p>
              <p className={styles.words}>{t.words}</p>
            </li>
          ))}
        </ol>
        <div className={styles.stamps} style={{ '--n': TURNS.length } as React.CSSProperties}>
          <p>Both say that it was good. Ama gets a stamp for {countryName('BR', lang)}, and Rafael one for {countryName('GH', lang)}.</p>
          <div aria-hidden="true" className={styles.pair}>
            {['BR', 'GH'].map((c) => <span key={c} dangerouslySetInnerHTML={{ __html: stamp(c) }} />)}
          </div>
        </div>
      </Reveal>
    </section>
  );
}

const LIT = ['BR', 'GH', 'JP', 'NO', 'PE'] as const;
/** The dots of a row that stand side by side are one dotted line, so the whole map is a few kilobytes on a slow connection. */
const points = (codes: readonly string[]) => {
  const rows = new Map<number, number[]>();
  for (const c of codes) {
    const d = (map.places as Record<string, { dots: number[] }>)[c]?.dots ?? [];
    for (let i = 0; i < d.length; i += 2) rows.set(d[i + 1]!, [...(rows.get(d[i + 1]!) ?? []), d[i]!]);
  }
  let out = '';
  for (const [y, all] of rows) {
    const xs = [...new Set(all)].sort((a, b) => a - b);
    for (let i = 0; i < xs.length; i += 1) {
      const from = xs[i]!;
      while (i + 1 < xs.length && Math.abs(xs[i + 1]! - xs[i]! - map.step * 10) <= 1) i += 1;
      out += `M${from / 10} ${y / 10}H${Math.round(xs[i]! + 2) / 10}`;
    }
  }
  return out;
};

/** The passport's map, as the app draws it: dots, never a border. */
export function PassportMap({ lang }: { lang: string }) {
  const names = new Intl.ListFormat(lang, { type: 'conjunction' }).format(LIT.map((c) => countryName(c, lang)).sort((a, b) => a.localeCompare(b, lang)));
  return (
    <section aria-labelledby="map-title">
      <h2 id="map-title">Your passport remembers</h2>
      <p className="lead">A place lights up when you have met someone from there. This one belongs to someone who met people from {names}. Yours is private.</p>
      <Reveal className={styles.map!}>
        <svg viewBox="0 0 360 177" aria-hidden="true" fill="none" strokeLinecap="round" strokeDasharray={`0 ${map.step}`}>
          <path d={points(MAP_PLACES.filter((c) => !(LIT as readonly string[]).includes(c)))} className={styles.rest} />
          {LIT.map((c, i) => {
            const [x, y] = middleOf(c);
            return (
              <g key={c} className={styles.lit} style={{ '--n': i, transformOrigin: `${x}px ${y}px` } as React.CSSProperties}>
                <path d={points([c])} />
              </g>
            );
          })}
        </svg>
      </Reveal>
    </section>
  );
}
