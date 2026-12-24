'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { findMatches } from '@yuhshi/registers/find';
import { EVERYWHERE, isOn, type Need } from '@yuhshi/registers/switches';
import { call } from '../lib/api';
import { countryName } from '../lib/model';
import { ALL_COUNTRIES, FOUNDING } from '../lib/places';

/**
 * Services and outside partners on or off, everywhere or in one place (registers/switches.v1.json). The place is chosen
 * once, then every switch shows how it stands there. Off works at once and says why; on needs a second staff member in
 * the live system. Only what YuhShi's server really asks for is listed. Every step is kept and shown.
 */
type Step = { place: string; step: 'asked' | 'on' | 'off' | 'taken-back'; by: string | null; note: string | null; at: string };
type Feature = {
  id: string; name: string; what: string; places: boolean; on: boolean; partner: boolean; needs?: Need; missing: string[];
  set: Array<{ place: string; on: boolean }>;
  asks: Array<{ place: string; at: string; mine: boolean }>;
  steps: Step[];
};
type Loaded = { oneIsEnough: boolean; coming: string[]; features: Feature[] };
const STEP = { asked: 'asked to switch on', on: 'switched on', off: 'switched off', 'taken-back': 'request taken back' } as const;
const ROLE: Record<string, string> = { payments: 'payments', payouts: 'payouts', 'local-payment-methods': 'local ways to pay', 'text-and-ussd': 'text messages', 'identity-check': 'identity checks', 'age-check': 'age checks', 'seller-check': 'seller checks', 'sign-in': 'signing in', gifs: 'GIFs' };
const placeName = (p: string) => (p === EVERYWHERE ? 'Everywhere' : countryName(p));
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const whatOf = (f: Feature) => {
  if (!f.partner) return f.what;
  const words = f.what.split(',').map((r) => ROLE[r] ?? r).join(', ');
  return `${words[0]!.toUpperCase()}${words.slice(1)}`;
};

export function SwitchesView({ announce }: { announce: (words: string) => void }) {
  const uid = useId();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [place, setPlace] = useState(EVERYWHERE);
  const [query, setQuery] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/switches');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const top = (
    <div className="intro">
      <h1>Switches</h1>
      <p className="muted">Choose a place, then switch a service or a partner on or off there. Off works at once. {data && !data.oneIsEnough ? 'On needs a second staff member.' : 'In test mode one person is enough to switch on.'}</p>
    </div>
  );
  if (error || !data)
    return (
      <div className="stack">
        {top}
        {error ? (
          <div className="message attention" role="alert">
            <p>{error}</p>
            <button type="button" className="button secondary" onClick={() => void load()}>
              Try again
            </button>
          </div>
        ) : (
          <p role="status" className="muted">
            Loading
          </p>
        )}
      </div>
    );
  const shown = findMatches(data.features, query, { name: (f) => f.name });
  const waiting = data.features.flatMap((f) => f.asks.map((a) => ({ f, a })));
  const steps = data.features
    .flatMap((f) => f.steps.map((s) => ({ f, s })))
    .filter((x) => place === EVERYWHERE || x.s.place === place || x.s.place === EVERYWHERE)
    .sort((a, b) => b.s.at.localeCompare(a.s.at))
    .slice(0, 30);
  const group = (title: string, about: string, rows: Feature[]) =>
    rows.length ? (
      <section className="card review stack" data-part="card" aria-label={title}>
        <div>
          <h2>{title}</h2>
          <p className="muted">{about}</p>
        </div>
        <ul className="switch-list">
          {rows.map((f) => (
            <SwitchRow key={`${f.id} ${place}`} feature={f} place={place} oneIsEnough={data.oneIsEnough} onChange={setData} announce={announce} />
          ))}
        </ul>
      </section>
    ) : null;
  return (
    <div className="stack">
      {top}
      {waiting.length ? <Waiting rows={waiting} onChange={setData} announce={announce} /> : null}
      <div className="card review" data-part="card">
        <div className="row">
          <div className="field grow">
            <label htmlFor={`${uid}-p`}>Place</label>
            <select id={`${uid}-p`} value={place} onChange={(e) => setPlace(e.target.value)}>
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
          <div className="field grow">
            <label htmlFor={`${uid}-q`}>Find a switch</label>
            <input id={`${uid}-q`} type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
          </div>
        </div>
      </div>
      {group('Services', 'Off stops new things only. What people have or agreed goes on, and leaving, money back, Report and Block always work.', shown.filter((f) => !f.partner))}
      {group('Outside partners', 'Off: nothing new goes to a partner and the next one for that place is used. Payments it already has are followed to the end. Its keys stay in Connections.', shown.filter((f) => f.partner && (place === EVERYWHERE || f.places)))}
      {shown.length ? null : <p className="muted">Nothing here has that name.</p>}
      {data.coming.length ? <p className="muted">{`Not built yet, so no switch: ${data.coming.join(', ')}.`}</p> : null}
      {steps.length ? (
        <section className="card review" data-part="card" aria-label="What happened">
          <details>
            <summary>What happened</summary>
            <ul>
            {steps.map(({ f, s }, i) => (
              <li key={i}>
                <strong>{f.name}</strong>
                {`: ${STEP[s.step]}, ${placeName(s.place)}`}
                {s.by ? <span dir="auto">{`, ${s.by}`}</span> : null}
                <span className="muted">{`, ${when(s.at)}`}</span>
                {s.note ? <p dir="auto">{s.note}</p> : null}
              </li>
            ))}
            </ul>
          </details>
        </section>
      ) : null}
    </div>
  );
}

type Changed = { onChange: (d: Loaded) => void; announce: (words: string) => void };
function useSend({ onChange, announce }: Changed) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const send = async (path: string, body: object, words: string): Promise<boolean> => {
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', path, body);
    setBusy(false);
    if (!r.ok) {
      setProblem(r.message);
      return false;
    }
    onChange(r);
    announce(words);
    return true;
  };
  return { busy, problem, setProblem, send };
}

function Waiting({ rows, ...changed }: { rows: Array<{ f: Feature; a: Feature['asks'][number] }> } & Changed) {
  const { busy, problem, send } = useSend(changed);
  return (
    <section className="card review stack" data-part="card" aria-label="Waiting for a second staff member">
      <h2>Waiting for a second staff member</h2>
      <ul className="switch-list">
        {rows.map(({ f, a }) => {
          const note = f.steps.find((s) => s.place === a.place && s.step === 'asked')?.note;
          return (
            <li key={`${f.id} ${a.place}`} className="stack-sm">
              <p>
                <strong>{`${f.name}, ${placeName(a.place)}`}</strong>: {a.mine ? 'you asked to switch it on.' : 'a colleague asked to switch it on. Do you agree?'} <span className="muted">{when(a.at)}</span>
              </p>
              {note ? <p dir="auto">{note}</p> : null}
              <div className="row">
                {a.mine ? null : (
                  <button type="button" className="button primary" disabled={busy} onClick={() => void send('/internal/v1/switches', { feature: f.id, place: a.place, on: true, note: note ?? undefined }, `${f.name}: on, ${placeName(a.place)}.`)}>
                    Agree
                  </button>
                )}
                <button type="button" className="button secondary" disabled={busy} onClick={() => void send('/internal/v1/switches/take-back', { feature: f.id, place: a.place }, 'The request is gone. Nothing changed.')}>
                  {a.mine ? 'Take it back' : 'Don’t agree'}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  );
}

function SwitchRow({ feature: f, place, oneIsEnough, ...changed }: { feature: Feature; place: string; oneIsEnough: boolean } & Changed) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const { busy, problem, setProblem, send } = useSend(changed);
  const set = new Map(f.set.map((s) => [s.place, s.on]));
  const everywhere = place === EVERYWHERE;
  const stopped = set.get(EVERYWHERE) === false;
  // What opens one country at a time is only stopped, or not, everywhere.
  const on = everywhere ? !stopped : isOn(f, set, place);
  const others = f.set.filter((s) => s.place !== EVERYWHERE && s.on !== f.on).map((s) => placeName(s.place));
  const ask = f.asks.find((a) => a.place === place);
  const barred = !on && !everywhere && f.missing.length > 0;
  // Open nowhere yet: there is nothing to stop.
  const nothing = everywhere && !f.on && !stopped && !others.length;
  const state = everywhere ? (stopped ? 'Off everywhere' : !f.on ? (others.length ? `Open in ${others.length}` : 'Open nowhere yet') : others.length ? `On, off in ${others.length}` : 'On') : stopped ? 'Off everywhere' : on ? 'On' : 'Off';
  // A reason is asked for before switching off, and before opening a country a lawyer had to clear.
  const why = on || (f.needs === 'counsel' && !everywhere && !oneIsEnough);
  const go = async () => {
    if (why && !note.trim()) return setProblem(on ? 'Say why it is switched off. The other staff read this.' : 'Say which lawyer cleared it for this country, and when.');
    const waits = !on && !oneIsEnough;
    if (await send('/internal/v1/switches', { feature: f.id, place, on: !on, note: note.trim() || undefined }, waits ? 'Asked. A second staff member has to agree.' : `${f.name}: ${on ? 'off' : 'on'}, ${placeName(place)}.`)) {
      setOpen(false);
      setNote('');
    }
  };
  const label = on ? 'Switch off' : oneIsEnough ? 'Switch on' : 'Ask to switch on';
  return (
    <li className="stack-sm">
      <div className="switch-row">
        <div className="grow">
          <h3 id={`${uid}-h`}>
            {f.name} <span className={`state ${state.startsWith('On') || state.startsWith('Open in') ? 'good' : 'progress'}`}>{state}</span>
          </h3>
          <p className="muted">{whatOf(f)}</p>
          {everywhere && others.length ? <p>{`${f.on ? 'Off' : 'Open'} in: ${others.join(', ')}`}</p> : null}
          {everywhere && !f.on && !stopped ? <p className="muted">Opens one country at a time: choose a country.</p> : null}
          {f.missing.length && !on ? <p>{`Can’t be switched on yet. Still missing: ${f.missing.join('; ')}.`}</p> : null}
          {!everywhere && stopped ? <p className="muted">Lift the stop under Everywhere first.</p> : null}
          {ask ? <p className="muted">Asked for. See the top of this page.</p> : null}
        </div>
        {(!everywhere && stopped) || ask || barred || nothing || open ? null : (
          <button type="button" className="button secondary" disabled={busy} aria-describedby={`${uid}-h`} onClick={() => (why ? setOpen(true) : void go())}>
            {label}
          </button>
        )}
      </div>
      {open ? (
        <>
          <div className="field">
            <label htmlFor={`${uid}-n`}>{on ? 'Why it is switched off' : 'Which lawyer cleared it, and when'}</label>
            <textarea id={`${uid}-n`} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
          </div>
          <div className="row">
            <button type="button" className="button primary" disabled={busy} onClick={() => void go()}>
              {`${label}: ${placeName(place)}`}
            </button>
            <button type="button" className="button secondary" onClick={() => { setOpen(false); setProblem(''); }}>
              Cancel
            </button>
          </div>
        </>
      ) : null}
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
    </li>
  );
}
