'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { call } from '../lib/api';
import { countryName } from '../lib/model';
import { ALL_COUNTRIES } from '../lib/places';

/**
 * YuhShi on basic phones (registers/basic-phone.v1.json; role connections): the code or number of each country once a
 * partner gives it, and the addresses the partners call. The addresses hold a key: they go only into a partner's own page.
 */
type Line = { country: string; way: 'dial' | 'text' | 'call'; number: string; partner: string; cost: 'free' | 'usual' };
type Desk = { lines: Line[]; addresses: { partner: string; way: Line['way']; url: string }[]; totals: { linked: number | null; daily: number | null }; waitsFor: string[] };
const WAY = { dial: 'Dial a code', text: 'Text a word', call: 'Have it read aloud' } as const;
const PARTNER: Record<string, string> = { 'africas-talking': 'Africa’s Talking', infobip: 'Infobip' };
const COST = { free: 'Free for people', usual: 'Their network’s usual price' } as const;
const EMPTY = { country: '', way: '', number: '', partner: '', cost: '' };

export function BasicPhonesView({ announce }: { announce: (words: string) => void }) {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState('');
  const [f, setF] = useState(EMPTY);
  const [problem, setProblem] = useState('');
  const [shown, setShown] = useState(false);
  const id = useId();
  const load = useCallback(async () => {
    setError('');
    const r = await call<Desk>('GET', '/internal/v1/basic-phones');
    if (r.ok) setDesk(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const save = async () => {
    const r = await call<Desk>('PUT', '/internal/v1/basic-phones/lines', f);
    if (!r.ok) return setProblem(r.message);
    setProblem('');
    setDesk(r);
    setF(EMPTY);
    announce('Saved. People can use it now.');
  };
  const remove = async (l: Line) => {
    const r = await call<Desk>('DELETE', `/internal/v1/basic-phones/lines/${l.country}/${l.way}`);
    if (!r.ok) return setProblem(r.message);
    setDesk(r);
    announce(`${countryName(l.country)}: taken away.`);
  };
  const pick = (k: keyof typeof EMPTY, label: string, options: [string, string][]) => (
    <div className="field">
      <label htmlFor={`${id}-${k}`}>{label}</label>
      <select id={`${id}-${k}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>
        <option value="">Choose</option>
        {options.map(([v, words]) => <option key={v} value={v}>{words}</option>)}
      </select>
    </div>
  );
  return (
    <div className="stack">
      <div className="intro">
        <h1>Basic phones</h1>
        <p className="muted">YuhShi on phones that can’t run apps. A country opens when its code or number is put in here, and closes when it is taken away.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : !desk ? (
        <p role="status" className="muted">Loading</p>
      ) : (
        <>
          <p>Phones linked: {desk.totals.linked ?? 'fewer than 5'}. Numbers without an account that get the phrase each day: {desk.totals.daily ?? 'fewer than 5'}.</p>
          {desk.lines.length ? (
            <ul className="cards" aria-label="Codes and numbers">
              {desk.lines.map((l) => (
                <li key={`${l.country}-${l.way}`} className="card review stack" data-part="card">
                  <p><strong>{countryName(l.country)}</strong> <span className="muted">· {WAY[l.way]}</span></p>
                  <p><bdi dir="ltr">{l.number}</bdi> <span className="muted">· {PARTNER[l.partner] ?? l.partner} · {COST[l.cost]}</span></p>
                  <button type="button" className="button secondary" aria-label={`Take away ${countryName(l.country)}, ${WAY[l.way]}`} onClick={() => void remove(l)}>Take away</button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty" data-part="card"><p><strong>No country has a code or number yet.</strong></p></div>
          )}
          <div className="card review stack" data-part="card">
            <h2>Put in a code or number</h2>
            {pick('country', 'Country', ALL_COUNTRIES.map((c): [string, string] => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], 'en')))}
            {pick('way', 'What people do', Object.entries(WAY))}
            {pick('partner', 'Partner', Object.entries(PARTNER))}
            <div className="field">
              <label htmlFor={`${id}-n`}>Code or number</label>
              <input id={`${id}-n`} value={f.number} autoComplete="off" onChange={(e) => setF({ ...f, number: e.target.value })} aria-describedby={`${id}-h`} />
              <p id={`${id}-h`} className="muted">A code such as *384*98#, or a number such as +2341700000.</p>
            </div>
            {pick('cost', 'What it costs people', Object.entries(COST))}
            {problem ? <p role="alert" className="message attention">{problem}</p> : null}
            <button type="button" className="button primary" onClick={() => void save()}>Save</button>
          </div>
          <div className="card review stack" data-part="card">
            <h2>Addresses for the partners</h2>
            <p className="muted">Each holds a key. Put it only in the partner’s own page, never in a chat or an email.</p>
            {shown ? (
              desk.addresses.map((a) => (
                <div className="field" key={`${a.partner}-${a.way}`}>
                  <label htmlFor={`${id}-${a.partner}-${a.way}`}>{PARTNER[a.partner]}: {WAY[a.way]}</label>
                  <input id={`${id}-${a.partner}-${a.way}`} readOnly value={a.url} onFocus={(e) => e.target.select()} />
                </div>
              ))
            ) : (
              <button type="button" className="button secondary" onClick={() => setShown(true)}>Show the addresses</button>
            )}
            <p className="muted">Before live: {desk.waitsFor.join('; ')}.</p>
          </div>
        </>
      )}
    </div>
  );
}
