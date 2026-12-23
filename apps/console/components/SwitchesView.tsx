'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { EVERYWHERE, isOn, type SwitchedFeature } from '@yuhshi/registers/switches';
import { call } from '../lib/api';
import { countryName } from '../lib/model';
import { ALL_COUNTRIES, FOUNDING } from '../lib/places';

/**
 * Features on or off, everywhere or in one place (registers/switches.v1.json). Off works at once and says why; on needs
 * a second staff member in the live system. Every step is kept and shown.
 */
type Feature = SwitchedFeature & {
  set: Array<{ place: string; on: boolean }>;
  asks: Array<{ place: string; at: string; mine: boolean }>;
  steps: Array<{ place: string; step: 'asked' | 'on' | 'off' | 'taken-back'; by: string | null; note: string | null; at: string }>;
};
type Loaded = { oneIsEnough: boolean; features: Feature[] };
const STEP = { asked: 'Asked to switch on', on: 'Switched on', off: 'Switched off', 'taken-back': 'Request taken back' } as const;
const placeName = (p: string) => (p === EVERYWHERE ? 'Everywhere' : countryName(p));
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export function SwitchesView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/switches');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1>Switches</h1>
        <p className="muted">Switch a feature on or off, everywhere or in one country. Off works at once. {data && !data.oneIsEnough ? 'On needs a second staff member.' : 'In test mode one person is enough to switch on.'}</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <p role="status" className="muted">
          Loading
        </p>
      ) : (
        data.features.map((f) => <FeatureCard key={f.id} feature={f} oneIsEnough={data.oneIsEnough} onChange={setData} announce={announce} />)
      )}
    </div>
  );
}

function FeatureCard({ feature: f, oneIsEnough, onChange, announce }: { feature: Feature; oneIsEnough: boolean; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [place, setPlace] = useState(EVERYWHERE);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const set = new Map(f.set.map((s) => [s.place, s.on]));
  const everywhere = isOn(f, set, null);
  const on = place === EVERYWHERE ? everywhere : isOn(f, set, place);
  // Off everywhere wins, so a country can't be switched on until that is.
  const held = place !== EVERYWHERE && !everywhere;
  const ask = f.asks.find((a) => a.place === place);
  const elsewhere = f.set.filter((s) => s.place !== EVERYWHERE && s.on !== f.on);

  const send = async (path: string, body: object, words: string) => {
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', path, body);
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    setNote('');
    onChange(r);
    announce(words);
  };
  const flip = (next: boolean) => {
    if (!next && !note.trim()) return setProblem('Say why it is switched off. The other staff read this.');
    const waits = next && !oneIsEnough && (!ask || ask.mine);
    void send('/internal/v1/switches', { feature: f.id, place, on: next, note: note.trim() || undefined }, waits ? 'Asked. A second staff member has to agree.' : `${f.name}: ${next ? 'on' : 'off'}, ${placeName(place)}.`);
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`}>
          {f.name} <span className={`state ${everywhere ? 'good' : 'progress'}`}>{everywhere ? 'On' : 'Off everywhere'}</span>
        </h2>
        <p className="muted">{f.what}</p>
        {elsewhere.length ? <p>{`${f.on ? 'Off' : 'On'} in: ${elsewhere.map((s) => placeName(s.place)).join(', ')}`}</p> : null}
      </div>
      {f.asks.length ? (
        <ul className="cards" aria-label="Waiting for a second staff member">
          {f.asks.map((a) => (
            <li key={a.place} className="message">
              <p>
                <strong>{placeName(a.place)}</strong>: {a.mine ? 'you asked to switch it on. A second staff member has to agree.' : 'a colleague asked to switch it on. Do you agree?'} <span className="muted">{when(a.at)}</span>
              </p>
              <div className="row">
                {a.mine ? null : (
                  <button type="button" className="button primary" disabled={busy} onClick={() => void send('/internal/v1/switches', { feature: f.id, place: a.place, on: true }, `${f.name}: on, ${placeName(a.place)}.`)}>
                    Agree
                  </button>
                )}
                <button type="button" className="button secondary" disabled={busy} onClick={() => void send('/internal/v1/switches/take-back', { feature: f.id, place: a.place }, 'The request is gone. Nothing changed.')}>
                  {a.mine ? 'Take it back' : 'Don’t agree'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {f.places ? (
        <div className="field">
          <label htmlFor={`${uid}-p`}>Where</label>
          <select id={`${uid}-p`} value={place} onChange={(e) => { setPlace(e.target.value); setProblem(''); }}>
            <option value={EVERYWHERE}>Everywhere</option>
            <optgroup label="Founding exchange">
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
      ) : null}
      {held ? (
        <p className="message">It is off everywhere. Switch it on everywhere first.</p>
      ) : ask ? null : on ? (
        <>
          <div className="field">
            <label htmlFor={`${uid}-n`}>Why it is switched off</label>
            <textarea id={`${uid}-n`} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="row">
            <button type="button" className="button secondary" disabled={busy} onClick={() => flip(false)}>
              {`Switch off: ${placeName(place)}`}
            </button>
          </div>
        </>
      ) : (
        <div className="row">
          <button type="button" className="button primary" disabled={busy} onClick={() => flip(true)}>
            {oneIsEnough ? `Switch on: ${placeName(place)}` : `Ask to switch on: ${placeName(place)}`}
          </button>
        </div>
      )}
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
      {f.steps.length ? (
        <details>
          <summary>What happened</summary>
          <ul>
            {f.steps.map((s, i) => (
              <li key={i}>
                {STEP[s.step]}, {placeName(s.place)}
                {s.by ? <span dir="auto">{`, ${s.by}`}</span> : null}
                <span className="muted">{`, ${when(s.at)}`}</span>
                {s.note ? <p dir="auto">{s.note}</p> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
