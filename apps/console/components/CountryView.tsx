'use client';

import { useEffect, useId, useState } from 'react';
import { call } from '../lib/api';
import { NEXT_WORDS, countryName, type CountrySlot } from '../lib/model';
import { ALL_COUNTRIES, FOUNDING } from '../lib/places';

type Loaded = { country: string; excluded: string | null; slots: CountrySlot[] };

/** One country at a glance (L21 phase 2): who serves each need there, and the next step for each partner. */
export function CountryView({ onOpenPartner }: { onOpenPartner: (id: string) => void }) {
  const [country, setCountry] = useState(FOUNDING[0] ?? 'NG');
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showWaiting, setShowWaiting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const uid = useId();

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    const t = setTimeout(() => live && setShowWaiting(true), 300);
    void call<Loaded>('GET', `/internal/v1/coverage/${country}`).then((res) => {
      if (!live) return;
      clearTimeout(t);
      setShowWaiting(false);
      setLoading(false);
      if (res.ok) setData(res);
      else setError(res.message);
    });
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [country, attempt]);

  return (
    <section aria-labelledby={`${uid}-h`} className="stack">
      <div className="intro">
        <h1 id={`${uid}-h`}>By country</h1>
        <p className="muted">Pick a country to see who serves each need there and what to do next. Gaps say why nobody does yet.</p>
      </div>
      <div className="filters">
        <div className="field">
          <label htmlFor={`${uid}-c`}>Country</label>
          <select id={`${uid}-c`} value={country} onChange={(e) => setCountry(e.target.value)}>
            <optgroup label="Founding Exchange">
              {FOUNDING.map((c) => (
                <option key={`f-${c}`} value={c}>
                  {countryName(c)}
                </option>
              ))}
            </optgroup>
            <optgroup label="Every country">
              {ALL_COUNTRIES.map((c) => (
                <option key={c} value={c}>
                  {countryName(c)}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
      </div>
      <div aria-live="polite" aria-busy={loading}>
        {error ? (
          <div className="empty" data-part="card">
            <p className="message attention" role="alert">
              {error}
            </p>
            <button type="button" className="button secondary" onClick={() => setAttempt((a) => a + 1)}>
              Try again
            </button>
          </div>
        ) : loading && showWaiting ? (
          <p className="muted">Loading</p>
        ) : data && data.country === country ? (
          <>
            {data.excluded ? <p className="message attention">{data.excluded}</p> : null}
            <ul className="slots">
              {data.slots.map((s) => (
                <li key={s.slot} className="slot" data-part="card">
                  <h2>{s.what}</h2>
                  {s.gap && !data.excluded ? <p className="muted">{s.gap}</p> : null}
                  {s.partners.length ? (
                    <ol className="partners">
                      {s.partners.map((p, i) => (
                        <li key={p.id}>
                          <span className="pname">
                            {p.name}
                            {i === 0 ? <span className="chip">First choice</span> : null}
                          </span>
                          <span className={`state ${p.next === 'live' ? 'good' : p.next === 'request-keys' ? 'none' : 'progress'}`}>{NEXT_WORDS[p.next]}</span>
                          <button type="button" className="button quiet" onClick={() => onOpenPartner(p.id)}>
                            Open<span className="sr"> {p.name}</span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </section>
  );
}
