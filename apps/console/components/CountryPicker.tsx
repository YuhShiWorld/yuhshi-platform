'use client';

import { useId, useMemo, useState } from 'react';
import { findMatches } from '@yuhshi/registers/find';
import { Act } from './Act';
import { countryName, type Connector, type Env } from '../lib/model';
import { FOUNDING, coveredBy } from '../lib/places';

/** Chooses the countries a partner is switched on in, from the countries it serves only. */
export function CountryPicker(props: { connector: Connector; env: Env; initial: string[]; busy: boolean; onSave: (wanted: string[]) => void; onCancel: () => void }) {
  const covered = useMemo(() => coveredBy(props.connector), [props.connector]);
  const [chosen, setChosen] = useState<Set<string>>(new Set(props.initial));
  const [query, setQuery] = useState('');
  const uid = useId();
  // The one search rule (rule "search"): names that start with what was typed first, then other words, then the code.
  const shown = findMatches(covered, query, { name: countryName, code: (c) => c });
  const founding = FOUNDING.filter((c) => covered.includes(c));

  const toggle = (code: string) =>
    setChosen((s) => {
      const n = new Set(s);
      if (n.has(code)) n.delete(code);
      else n.add(code);
      return n;
    });

  return (
    <fieldset className="picker">
      <legend>
        Countries for {props.connector.name} {props.env === 'test' ? 'test' : 'live'} · {chosen.size} chosen of {covered.length}
      </legend>
      <div className="row">
        <div className="field grow">
          <label htmlFor={`${uid}-q`}>Find a country</label>
          <input id={`${uid}-q`} type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
        </div>
      </div>
      <div className="row">
        {founding.length ? (
          <button type="button" className="button quiet" onClick={() => setChosen((s) => new Set([...s, ...founding]))}>
            Add the Founding Exchange ({founding.length})
          </button>
        ) : null}
        <Act type="button" className="button quiet" onClick={() => setChosen(new Set())} needs={[!chosen.size && 'Choose at least one country.']}>
          Clear
        </Act>
      </div>
      {shown.length ? (
        <ul className="country-list" aria-label="Countries this partner serves">
          {shown.map((code) => (
            <li key={code}>
              <label className="check">
                <input type="checkbox" checked={chosen.has(code)} onChange={() => toggle(code)} />
                <span>{countryName(code)}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No country matches. {props.connector.name} may not serve it yet: see By country.</p>
      )}
      <div className="row">
        <button type="button" className="button primary" onClick={() => props.onSave([...chosen].sort())} disabled={props.busy} aria-busy={props.busy}>
          {props.busy ? 'Working' : props.env === 'live' ? 'Ask to go live' : 'Save countries'}
        </button>
        <button type="button" className="button quiet" onClick={props.onCancel} disabled={props.busy}>
          Cancel
        </button>
      </div>
    </fieldset>
  );
}
