'use client';

import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import { giftName, signalWords } from '../lib/gifts';

/**
 * Held YuhGifts (Master Blueprint L25, W4; owner 2026-12-16: Send YuhGift with YuhPoints): a gift with fraud signals is
 * never refused by a machine. It is held here for a person with the safety role: Release gives the receivers their
 * points; Return gives the giver back every point. Nobody decides on a gift they are part of.
 */
type Item = { sendId: string; gift: string; from: string | null; to: Array<string | null>; place: string; placeId: string; points: number; at: string | null; signals: string[] };

const handle = (u: string | null) => (u ? `@${u.replace(/([._])/g, '$1\u200b')}` : 'someone who left');

export function GiftsView({ announce }: { announce: (words: string) => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState('');
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    const r = await call<{ items: Item[] }>('GET', '/internal/v1/gifts/held');
    if (r.ok) setItems(r.items);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (it: Item, release: boolean) => {
    setBusy(it.sendId);
    const r = await call('POST', `/internal/v1/gifts/${it.sendId}/${release ? 'release' : 'return'}`);
    setBusy(null);
    if (!r.ok) return setProblems((p) => ({ ...p, [it.sendId]: r.message }));
    announce(release ? 'Released. The receivers get their points.' : 'Returned. The giver has every point back.');
    void load();
  };

  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">Held YuhGifts</h1>
        <p className="muted">Gifts held because something looked like gaming the points, such as two people sending gifts back and forth. Look at who and where, then release or return. Never because of who someone is.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : items === null ? (
        <p role="status" className="muted">
          Loading
        </p>
      ) : items.length === 0 ? (
        <div className="empty" data-part="card">
          <p>
            <strong>No gifts held.</strong>
          </p>
        </div>
      ) : (
        <ul className="cards" aria-label="Gifts held">
          {items.map((it) => (
            <li key={it.sendId} data-part="card" className="card review stack">
              <p>
                <strong>{giftName(it.gift)}</strong>
                <span className="muted"> · {it.points.toLocaleString('en')} YuhPoints</span>
              </p>
              <p dir="ltr">
                {handle(it.from)} → {it.to.map(handle).join(' and ')}
              </p>
              <p className="muted">
                {it.place === 'group-call' ? 'In a G-YuhGo call' : 'On a video'} · {signalWords(it.signals)}
              </p>
              {problems[it.sendId] ? (
                <p className="error" role="alert">
                  {problems[it.sendId]}
                </p>
              ) : null}
              <div className="row">
                <button type="button" className="button primary" disabled={busy === it.sendId} onClick={() => void decide(it, true)}>
                  Release
                </button>
                <button type="button" className="button secondary" disabled={busy === it.sendId} onClick={() => void decide(it, false)}>
                  Return to the giver
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
