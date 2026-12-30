'use client';
import { useEffect, useId, useState } from 'react';
import { choosePlace, useChosenPlace } from '../lib/chosen-place';
import { CountryFlag, loadFlagsSoon } from './CountryFlag';
import styles from './home.module.css';

type Countries = Array<{ code: string; name: string }>;
const got = new Map<string, string>();

/** The empty place in the passport: the stamp of the country the visitor chose comes down on it. The words are in StampChoice. */
export function YourStamp({ className }: { className?: string }) {
  const code = useChosenPlace();
  const [svg, setSvg] = useState<{ code: string; svg: string } | null>(null);
  useEffect(() => {
    if (!code) return;
    let here = true;
    const kept = got.get(code);
    if (kept) return setSvg({ code, svg: kept });
    // A stamp is a picture beside its words: where it can't be fetched, the place simply stays empty.
    void fetch(`/api/stamp/${code}`).then(async (r) => {
      if (!r.ok) return;
      const text = await r.text();
      got.set(code, text);
      if (here) setSvg({ code, svg: text });
    }).catch(() => undefined);
    return () => void (here = false);
  }, [code]);
  const there = svg && svg.code === code;
  return <span className={`${className} ${there ? styles.landed : styles.empty}`} key={there ? code : 'empty'} dangerouslySetInnerHTML={{ __html: there ? svg.svg : '' }} />;
}

export function StampChoice({ countries }: { countries: Countries }) {
  const id = useId();
  const code = useChosenPlace();
  const name = countries.find((c) => c.code === code)?.name;
  return (
    <div className={styles.choice} data-needs-script>
      <div className="field">
        <label htmlFor={id}>See your country’s stamp</label>
        <div className={code ? 'select-flag chosen' : 'select-flag'}>
          {code ? <CountryFlag code={code} /> : null}
          <select id={id} value={code} onPointerDown={loadFlagsSoon} onFocus={loadFlagsSoon} onChange={(e) => choosePlace(e.currentTarget.value)}>
            <option value="" disabled>Choose your country</option>
            {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <p className={styles.said} aria-live="polite">
        {name ? <><strong>{name}.</strong> People get this stamp when they meet someone from there. <a href="#pledge">Bring YuhShi there</a></> : 'Every place has a stamp of its own. No two are the same.'}
      </p>
    </div>
  );
}
