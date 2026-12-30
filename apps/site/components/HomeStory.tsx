import { countryName } from '@yuhshi/geo';
import { flagSvg, loadFlags } from '@yuhshi/icons/src/flags/index';
import { MAP_PLACES, middleOf } from '@yuhshi/registers/passport';
import map from '../../../registers/world-map.v1.json';
import styles from './home.module.css';
import notes from '../../../registers/culture-notes.v1.json';
import { quietIcon, stampOf } from '../lib/stamps';
import { Greetings } from './Greetings';
import { Reveal } from './Reveal';
import { Tilt } from './Tilt';
import { YourStamp } from './YourStamp';

/** One YuhShi from beginning to end. The two people and their words are made up, and the page says so. */
const TURNS = [
  { who: 'Ama', from: 'GH', does: 'shares', words: 'This is how we say welcome: Akwaaba.', me: true },
  { who: 'Rafael', from: 'BR', does: 'tries it', words: 'Akwaaba! I said it to my grandmother at the door. She said it back.', me: false },
  { who: 'Rafael', from: 'BR', does: 'shares', words: 'Our breakfast is pão de queijo, a warm little cheese bread.', me: false },
  { who: 'Ama', from: 'GH', does: 'tries it', words: 'I baked them with the cheese I could find. My brother ate four.', me: true },
] as const;

/** The places of the person whose passport the page shows: open at the top, and lit on the map further down. */
const LIT = ['BR', 'GH', 'JP', 'NO', 'PE'] as const;

/** An open YuhPassport with real stamps, and one empty place for the visitor's own country. */
export function OpenPassport({ lang }: { lang: string }) {
  return (
    <Tilt className={styles.table!}><div className={styles.book} role="img" aria-label={`An open YuhPassport with stamps for ${placeNames(lang)}`}>
      <div className={styles.page}>
        {LIT.slice(0, 3).map((c, i) => <span key={c} className={`${styles.stamp} ${styles[`spot${i}`]}`} style={{ '--n': i } as React.CSSProperties} dangerouslySetInnerHTML={stampOf(c)} />)}
      </div>
      <div className={styles.page}>
        {LIT.slice(3).map((c, i) => <span key={c} className={`${styles.stamp} ${styles[`spot${i + 3}`]}`} style={{ '--n': i + 3 } as React.CSSProperties} dangerouslySetInnerHTML={stampOf(c)} />)}
        <YourStamp className={`${styles.stamp} ${styles.spot5}`} />
      </div>
    </div></Tilt>
  );
}

/** Browsers and servers call Twi by the name of its whole family, Akan. */
const OWN: Record<string, string> = { tw: 'Twi' };
/** Everyday greetings, as people write them (registers/culture-notes.v1.json greetings), A to Z by the language's name. English is what the page is in. */
export function HelloSlider({ lang }: { lang: string }) {
  const names = new Intl.DisplayNames([lang], { type: 'language' });
  const greetings = Object.entries(notes.greetings.byLanguage as Record<string, string[]>)
    .filter(([code]) => code !== 'en')
    .map(([code, words]) => ({ lang: code, dir: code === 'ar' ? 'rtl' as const : 'ltr' as const, name: OWN[code] ?? names.of(code) ?? code, words }))
    .sort((a, b) => a.name.localeCompare(b.name, lang));
  return (
    <section aria-labelledby="hello-title" className={`band ${styles.hello}`}>
      <div className={styles.middle}>
        <h2 id="hello-title">It starts with a hello</h2>
        <p className="lead">How people greet each other at this time of day.</p>
      </div>
      <Greetings greetings={greetings} icons={{ hear: quietIcon('pronounce'), pause: quietIcon('pause'), play: quietIcon('play'), back: quietIcon('back') }} />
    </section>
  );
}

export async function YuhShiStory({ lang }: { lang: string }) {
  await loadFlags();
  return (
    <section aria-labelledby="story-title" className={styles.sides}>
      <div className={styles.say}>
        <h2 id="story-title">What a YuhShi looks like</h2>
        <p className="lead">An example. Ama lives in {countryName('GH', lang)}, Rafael in {countryName('BR', lang)}. They have never met.</p>
      </div>
      <Reveal className={styles.story!}>
        <ol className={styles.turns}>
          {TURNS.map((t, i) => (
            <li key={i} className={t.me ? styles.me : styles.them} style={{ '--n': i } as React.CSSProperties}>
              <p className={styles.who}><span className="flag" aria-hidden="true" dangerouslySetInnerHTML={{ __html: flagSvg(t.from) ?? '' }} /><span><strong>{t.who}</strong> {t.does}</span></p>
              <p className={styles.words}>{t.words}</p>
            </li>
          ))}
        </ol>
        <div className={styles.stamps} style={{ '--n': TURNS.length } as React.CSSProperties}>
          <p>Both say that it was good. Ama gets a stamp for {countryName('BR', lang)}, and Rafael one for {countryName('GH', lang)}.</p>
          <div aria-hidden="true" className={styles.pair}>
            {['BR', 'GH'].map((c) => <span key={c} dangerouslySetInnerHTML={stampOf(c)} />)}
          </div>
        </div>
      </Reveal>
    </section>
  );
}

const placeNames = (lang: string) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(LIT.map((c) => countryName(c, lang)).sort((a, b) => a.localeCompare(b, lang)));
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

/** From one lit place to the next, a line of light that bends upwards. */
const WAYS = (['GH', 'BR', 'PE', 'NO', 'JP'] as const).map((c) => middleOf(c));
const way = ([x1, y1]: readonly number[], [x2, y2]: readonly number[]) => `M${x1} ${y1}Q${(x1! + x2!) / 2} ${Math.min(y1!, y2!) - Math.abs(x1! - x2!) * 0.22} ${x2} ${y2}`;

/** The passport's map, as the app draws it: dots, never a border. */
export function PassportMap({ lang }: { lang: string }) {
  return (
    <section aria-labelledby="map-title" className={styles.nightBand}>
      <div className={styles.middle}>
      <h2 id="map-title">Your passport remembers</h2>
      <p className="lead">A place lights up when you have met someone from there. This one belongs to someone who met people from {placeNames(lang)}. Yours is private.</p>
      </div>
      <Reveal className={styles.map!}>
        <svg viewBox="0 0 360 177" aria-hidden="true" fill="none" strokeLinecap="round" strokeDasharray={`0 ${map.step}`}>
          <path d={points(MAP_PLACES.filter((c) => !(LIT as readonly string[]).includes(c)))} className={styles.rest} />
          {WAYS.slice(1).map((to, i) => <path key={i} d={way(WAYS[i]!, to)} pathLength={1} className={styles.way} style={{ '--n': i } as React.CSSProperties} />)}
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
