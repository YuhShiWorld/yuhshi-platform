'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { Act } from './Act';
import { call } from '../lib/api';

/**
 * The rights registry desk (the copyright check; owner 2026-12-10, registers/rights.v1.json): songs people registered,
 * waiting for a legal reviewer. Approve and the song counts at once; refuse with a reason the person sees. Never a song
 * you registered yourself. Songs from upheld copyright notices are added from the notice's case.
 */
type Song = { id: string; title: string; artist: string; holder: string | null; contact: string | null; seconds: number; createdAt: string };

export function RightsView({ announce }: { announce: (words: string) => void }) {
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    const r = await call<{ songs: Song[] }>('GET', '/internal/v1/rights/waiting');
    if (r.ok) setSongs(r.songs);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (id: string, approve: boolean, note: string) => {
    const r = await call('POST', `/internal/v1/rights/songs/${id}/decide`, { approve, ...(note ? { note } : {}) });
    if (!r.ok) return announce(r.message);
    announce(approve ? 'Approved. The song counts from now on.' : 'Refused. The person sees your reason.');
    void load();
  };

  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">Rights registry</h1>
        <p className="muted">Songs people registered for the copyright check. Approve and a song counts at once; refuse with a reason the person sees. Songs you registered yourself go to someone else.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : songs === null ? (
        <p role="status" className="muted">Loading</p>
      ) : songs.length === 0 ? (
        <div className="empty" data-part="card"><p><strong>Nothing waiting.</strong></p></div>
      ) : (
        <ul className="cards" aria-label="Songs waiting for review">
          {songs.map((s) => <SongCard key={s.id} s={s} onDecide={decide} />)}
        </ul>
      )}
    </div>
  );
}

function SongCard({ s, onDecide }: { s: Song; onDecide: (id: string, approve: boolean, note: string) => void }) {
  const [note, setNote] = useState('');
  const noteId = useId();
  const minutes = `${Math.floor(s.seconds / 60)}:${String(s.seconds % 60).padStart(2, '0')}`;
  return (
    <li className="card review stack" data-part="card">
      <p>
        <strong>{s.title}</strong>
        <span className="muted"> · {s.artist} · {minutes} · sent {new Date(s.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
      </p>
      <p className="muted">Rights held by {s.holder ?? 'not given'} · contact {s.contact ? <Breakable text={s.contact} /> : 'not given'}</p>
      <div className="field">
        <label htmlFor={noteId}>Reason the person sees (needed to refuse)</label>
        <input id={noteId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </div>
      <div className="row">
        <button type="button" className="button primary" onClick={() => onDecide(s.id, true, note)}>Approve</button>
        <Act type="button" className="button secondary" needs={[!note.trim() && 'Write the reason. The person reads it.']} onClick={() => onDecide(s.id, false, note)}>Refuse</Act>
      </div>
    </li>
  );
}

/** An email address that may break only after its @ and full stops, never inside a word. */
function Breakable({ text }: { text: string }) {
  const bits = text.split(/(?<=[@.])/);
  return <>{bits.map((b, i) => <span key={i}>{b}{i < bits.length - 1 ? <wbr /> : null}</span>)}</>;
}
