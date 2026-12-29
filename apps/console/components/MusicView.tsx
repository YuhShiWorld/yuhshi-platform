'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { music } from '@yuhshi/registers/music';
import { call } from '../lib/api';
import { Go } from './Go';

/**
 * Music from partners (registers/music.v1.json): Pixabay tracks, picked one by one because Pixabay has no API for music.
 * One person adds a track from its page on pixabay.com/music and its MP3 on cdn.pixabay.com; YuhShi's server reads the
 * file from there only and cleans it; a second person approves it. Anyone can take one down, with a reason. Pixabay's
 * tracks reach people only once its partner switch is on (Partners), which waits for counsel. Epidemic Sound needs only
 * its key, in Partners.
 */
type Track = { key: string; title: string; artists: string[]; seconds: number; mood: string | null; page: string; state: 'waiting' | 'open' | 'down'; yours: boolean; approvedByYou: boolean; downWhy: string | null; at: string };
type Board = { switchedOn: boolean; waitsFor: string[]; tracks: Track[] };
const STATE = { waiting: 'Waiting for a second person', open: 'Open to people', down: 'Taken down' };
const moods = [...music.moods].sort((a, b) => a.localeCompare(b, 'en'));
const named = (m: string) => m[0]!.toUpperCase() + m.slice(1);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function MusicView({ announce }: { announce: (words: string) => void }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Board>('GET', '/internal/v1/music/picked');
    if (r.ok) setBoard(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (key: string, decision: 'approve' | 'down', why = '') => {
    const r = await call('POST', `/internal/v1/music/picked/${encodeURIComponent(key)}`, { decision, ...(why ? { why } : {}) });
    if (!r.ok) return announce(r.message);
    announce(decision === 'approve' ? 'Approved. It shows in Add sound while Pixabay is switched on.' : 'Taken down. New videos can’t use it.');
    void load();
  };

  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">Music</h1>
        <p className="muted">Tracks from Pixabay for Add sound. One person adds a track, another approves it. Epidemic Sound needs only its key, in Partners.</p>
      </div>
      {board && !board.switchedOn ? (
        <div className="message" role="status" data-part="card">
          <p><strong>Pixabay is switched off.</strong> Approved tracks show once it is switched on in Partners. It waits for {board.waitsFor.join('; ')}.</p>
        </div>
      ) : null}
      <AddTrack onAdded={(words) => { announce(words); void load(); }} />
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : board === null ? (
        <p role="status" className="muted">Loading</p>
      ) : board.tracks.length === 0 ? (
        <div className="empty" data-part="card"><p><strong>No tracks yet.</strong></p></div>
      ) : (
        <ul className="cards" aria-label="Pixabay tracks">
          {board.tracks.map((t) => <TrackCard key={t.key} t={t} onDecide={decide} />)}
        </ul>
      )}
    </div>
  );
}

function AddTrack({ onAdded }: { onAdded: (words: string) => void }) {
  const ids = { page: useId(), file: useId(), title: useId(), artists: useId(), mood: useId() };
  const [f, setF] = useState({ page: '', file: '', title: '', artists: '', mood: '' });
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const add = async () => {
    setBusy(true);
    setProblem('');
    const r = await call<{ key: string }>('POST', '/internal/v1/music/picked', { page: f.page, file: f.file, title: f.title, artists: f.artists, mood: f.mood });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    setF({ page: '', file: '', title: '', artists: '', mood: '' });
    onAdded('Added. It waits for someone else to approve it.');
  };
  return (
    <form className="card stack" data-part="card" onSubmit={(e) => { e.preventDefault(); void add(); }} aria-label="Add a Pixabay track">
      <h2 className="name-title">Add a track</h2>
      <div className="field">
        <label htmlFor={ids.page}>Its page on pixabay.com/music</label>
        <input id={ids.page} type="url" inputMode="url" autoComplete="off" value={f.page} onChange={set('page')} />
      </div>
      <div className="field">
        <label htmlFor={ids.file}>Its MP3 address on cdn.pixabay.com</label>
        <input id={ids.file} type="url" inputMode="url" autoComplete="off" value={f.file} onChange={set('file')} />
      </div>
      <div className="field">
        <label htmlFor={ids.title}>Title</label>
        <input id={ids.title} value={f.title} maxLength={120} onChange={set('title')} />
      </div>
      <div className="field">
        <label htmlFor={ids.artists}>Who made it</label>
        <input id={ids.artists} value={f.artists} maxLength={200} onChange={set('artists')} aria-describedby={`${ids.artists}-hint`} />
        <p className="hint" id={`${ids.artists}-hint`}>Up to 4 names, with commas between them.</p>
      </div>
      <div className="field">
        <label htmlFor={ids.mood}>Mood</label>
        <select id={ids.mood} value={f.mood} onChange={set('mood')}>
          <option value="">Choose a mood</option>
          {moods.map((m) => <option key={m} value={m}>{named(m)}</option>)}
        </select>
      </div>
      {problem ? <p className="message attention" role="alert">{problem}</p> : null}
      <div className="row">
        <Go busy={busy} needs={[[!!f.page, 'Paste the address of the track’s page.', ids.page], [!!f.file, 'Paste the address of the sound file.', ids.file], [!!f.title, 'Write the title.', ids.title], [!!f.artists, 'Write who made it.', ids.artists], [!!f.mood, 'Choose a mood.', ids.mood]]} type="submit">{busy ? 'Checking the file' : 'Add'}</Go>
      </div>
    </form>
  );
}

function TrackCard({ t, onDecide }: { t: Track; onDecide: (key: string, decision: 'approve' | 'down', why?: string) => void }) {
  const [why, setWhy] = useState('');
  const whyId = useId();
  return (
    <li className="card review stack" data-part="card">
      <p>
        <strong>{t.title}</strong>
        <span className="muted"> · {t.artists.join(', ')} · {t.mood ? named(t.mood) : 'No mood'} · {clock(t.seconds)}</span>
      </p>
      <p className="muted">{STATE[t.state]}{t.downWhy ? `: ${t.downWhy}` : ''} · added {new Date(t.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}{t.yours ? ' by you' : ''}</p>
      <p><a href={t.page} target="_blank" rel="noreferrer noopener">Open its page on Pixabay</a></p>
      {t.state !== 'down' ? (
        <>
          <div className="field">
            <label htmlFor={whyId}>Why it is taken down (needed to take it down)</label>
            <input id={whyId} value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} />
          </div>
          <div className="row">
            {t.state === 'waiting' && !t.yours ? <button type="button" className="button primary" onClick={() => onDecide(t.key, 'approve')}>Approve</button> : null}
            <Go look="secondary" needs={[[!!why.trim(), 'Write why first.', whyId]]} onClick={() => onDecide(t.key, 'down', why)}>Take down</Go>
          </div>
        </>
      ) : null}
    </li>
  );
}
