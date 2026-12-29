'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { DayBox, dayHere } from './DayBox';
import { divided, worldDays } from '@yuhshi/registers/world-days';
import { call } from '../lib/api';
import { countryName } from '../lib/model';
import { ALL_COUNTRIES } from '../lib/places';

/**
 * City twin days (registers/world-days.v1.json twin): two cities paired for a day. One person makes it, another approves it;
 * anyone with the role can take it off. Nobody sees it before it is approved.
 */
type Twin = { id: string; a_city: string; a_country: string; b_city: string; b_country: string; day: string; state: 'waiting' | 'approved' | 'off'; mine: boolean; past: boolean };
type Board = { twins: Twin[] };
const SAYS = { waiting: 'Waits for someone else’s approval', approved: 'Approved', off: 'Taken off' } as const;
const EMPTY = { aCity: '', aCountry: '', bCity: '', bCountry: '', day: '' };

export function TwinDaysView({ announce }: { announce: (words: string) => void }) {
  const id = useId();
  const [b, setB] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setError('');
    const r = await call<Board>('GET', '/internal/v1/twin-days');
    if (r.ok) setB(r);
    else setError(r.message);
  }, []);
  useEffect(() => void load(), [load]);
  const send = async (path: string, body: object, done: string) => {
    setBusy(true);
    setProblem('');
    const r = await call<Board>('POST', path, body);
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    setB(r);
    announce(done);
    if (path === '/internal/v1/twin-days') setForm(EMPTY);
  };
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const city = (k: 'aCity' | 'bCity', c: 'aCountry' | 'bCountry', words: string) => (
    <>
      <div className="field"><label htmlFor={`${id}-${k}`}>{words} city</label><input id={`${id}-${k}`} value={form[k]} maxLength={worldDays.twin.cityMax} onChange={set(k)} /></div>
      <div className="field"><label htmlFor={`${id}-${c}`}>{words} city’s country</label><select id={`${id}-${c}`} value={form[c]} onChange={set(c)}><option value="">Choose a country</option>{ALL_COUNTRIES.map((x) => <option key={x} value={x}>{countryName(x)}</option>)}</select></div>
    </>
  );
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">City twin days</h1>
        <p className="muted">Two cities in different countries share a day. People say themselves which city they know and meet someone who knows the other. YuhShi shows it from {worldDays.twin.showDaysBefore} days before.</p>
      </div>
      {error ? <div className="message attention" role="alert"><p>{error}</p><button type="button" className="button secondary" onClick={() => void load()}>Try again</button></div> : null}
      <form className="card review stack" data-part="card" onSubmit={(e) => { e.preventDefault(); void send('/internal/v1/twin-days', form, 'Made. Someone else approves it.'); }}>
        <h2>Pair two cities</h2>
        {city('aCity', 'aCountry', 'First')}
        {city('bCity', 'bCountry', 'Second')}
        <div className="field"><DayBox id={`${id}-day`} label="Day" min={dayHere()} value={form.day} onChange={(day) => setForm((x) => ({ ...x, day }))} /></div>
        {problem ? <p className="error" role="alert">{problem}</p> : null}
        <div className="row"><button type="submit" className="button primary" disabled={busy}>Make it</button></div>
      </form>
      {!b ? (error ? null : <p role="status" className="muted">Loading</p>)
        : b.twins.length ? (
          <ul className="cards" aria-label="City twin days">
            {b.twins.map((t) => (
              <li key={t.id} className="card review stack" data-part="card">
                <h2>{divided(t.a_city)} and {divided(t.b_city)}</h2>
                <p>{countryName(t.a_country)} and {countryName(t.b_country)} · {new Date(`${t.day}T12:00:00Z`).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' })}</p>
                <p className="muted">{t.past ? 'Over' : SAYS[t.state]}</p>
                {t.state !== 'off' && !t.past ? (
                  <div className="row">
                    {t.state === 'waiting' && !t.mine ? <button type="button" className="button primary" disabled={busy} onClick={() => void send(`/internal/v1/twin-days/${t.id}`, { step: 'approve' }, 'Approved. People see it now, or two weeks before.')}>Approve</button> : null}
                    <button type="button" className="button secondary" disabled={busy} onClick={() => void send(`/internal/v1/twin-days/${t.id}`, { step: 'off' }, 'Taken off.')}>Take it off</button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : <div className="empty" data-part="card"><p><strong>No city twin days yet.</strong></p><p>The ones you make show here.</p></div>}
    </div>
  );
}
