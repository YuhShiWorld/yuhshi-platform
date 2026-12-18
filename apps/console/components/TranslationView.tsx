'use client';

import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';

/**
 * Translation ratings (RATING, owner 2026-12-17, LOCKED; B23 board): what readers said about YuhShi's translations, by
 * language pair, groups under 5 hidden, never who. The urgent queue holds translations called offensive until a fixed
 * one has passed testing. No rewards, no public numbers.
 */
type Pair = { from: string; to: string; kind: string; n: number; average: number; offensive: number };
type Urgent = { kind: string; id: string; to: string; since: string };

const name = (code: string) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
};

export function TranslationView({ announce }: { announce: (words: string) => void }) {
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [urgent, setUrgent] = useState<Urgent[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<{ pairs: Pair[]; urgent: Urgent[] }>('GET', '/internal/v1/translation/ratings');
    if (r.ok) {
      setPairs(r.pairs);
      setUrgent(r.urgent ?? []);
    } else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const fixed = async (u: Urgent) => {
    const r = await call('POST', '/internal/v1/translation/fixed', { textKind: u.kind, textId: u.id, to: u.to });
    if (!r.ok) return announce(r.message);
    announce('Marked fixed. The improved translation shows again.');
    void load();
  };
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">Translation ratings</h1>
        <p className="muted">What readers said about YuhShi’s translations, by language pair. Groups under 5 are hidden and nobody is named.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : pairs === null ? (
        <p role="status" className="muted">
          Loading
        </p>
      ) : (
        <>
          <section className="stack" aria-labelledby="urgent-title">
            <h2 id="urgent-title">To fix first</h2>
            {urgent.length === 0 ? (
              <div className="empty" data-part="card">
                <p>Nothing called offensive is waiting.</p>
              </div>
            ) : (
              <ul className="cards" aria-label="Translations to fix first">
                {urgent.map((u) => (
                  <li key={`${u.kind}:${u.id}:${u.to}`} data-part="card" className="card review stack">
                    <p>
                      <strong>Into {name(u.to)}</strong>
                      <span className="muted">
                        {' '}
                        · {u.kind === 'comments' ? 'a YuhComment' : u.kind} · since {new Date(u.since).toLocaleDateString()}
                      </span>
                    </p>
                    <p className="muted" title={u.id}>
                      Reference <bdi dir="ltr">…{u.id.slice(-8)}</bdi>
                    </p>
                    <div className="row">
                      <button type="button" className="button secondary" onClick={() => void fixed(u)}>
                        Mark fixed
                      </button>
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => {
                          void navigator.clipboard?.writeText(u.id).then(
                            () => announce('Reference copied.'),
                            () => announce(u.id),
                          );
                        }}
                      >
                        Copy reference
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="stack" aria-labelledby="pairs-title">
            <h2 id="pairs-title">By language pair</h2>
            {pairs.length === 0 ? (
              <div className="empty" data-part="card">
                <p>
                  <strong>No groups of 5 ratings yet.</strong>
                </p>
              </div>
            ) : (
              <ul className="cards" aria-label="Ratings by language pair">
                {pairs.map((p) => (
                  <li key={`${p.from}:${p.to}:${p.kind}`} data-part="card" className="card review stack">
                    <p>
                      <strong>
                        {name(p.from)} to {name(p.to)}
                      </strong>
                      <span className="muted"> · {p.kind === 'comments' ? 'YuhComments' : p.kind}</span>
                    </p>
                    <p>
                      {/* Below 3 is said in words and bold, not by colour alone. */}
                      <bdi>{p.average < 3 ? <strong>{p.average.toFixed(1)} of 5, needs work</strong> : <span className="muted">{p.average.toFixed(1)} of 5</span>}</bdi>
                      <span className="muted">
                        {' '}
                        · {p.n} ratings{p.offensive ? ` · ${p.offensive} called offensive` : ''}
                      </span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
