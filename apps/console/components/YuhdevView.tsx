'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { ecosystemNames } from '@yuhshi/contracts';
import type { DevReason, DevTier } from '@yuhshi/registers/yuhdev';
import { call } from '../lib/api';
import { breakable } from './CasesView';

/** YuhDev (registers/yuhdev.v1.json): who uses YuhAPI, for what and how much this month, and switching one off. Never a key. */
type Item = { id: string; business: string | null; person: string | null; country: string | null; what: string; tier: DevTier; keys: number; calls: number; chars: number; since: string; off: { reason: DevReason; note: string | null } | null; canAct: boolean };
type Loaded = { items: Item[]; reasons: DevReason[]; steps: Array<{ id: string; did: 'on' | 'off'; reason: DevReason | null; by: string | null; at: string }> };
const REASON: Record<DevReason, string> = {
  rules: 'Broke a rule of YuhDev', resale: 'Sold what YuhAPI gave on its own', tracking: 'Collected or followed people', load: 'Too many calls for YuhShi', unsafe: 'A key was in the open, or people were at risk',
};
/** Inside a sentence only the first letter changes: Yuh names keep theirs. */
const inside = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const place = (c: string) => new Intl.DisplayNames('en', { type: 'region' }).of(c) ?? c;
const n = (x: number, one: string, many: string) => `${x.toLocaleString('en')} ${x === 1 ? one : many}`;
const Name = ({ name }: { name: string }) => <span dir="ltr" className="break">{breakable(`@${name}`)}</span>;

export function YuhdevView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/yuhdev');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1>YuhDev</h1>
        <p className="muted">Who uses YuhAPI and for what. The ones switched off are first, then those with the most calls this month.</p>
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
        <>
          {data.items.length ? null : <p className="message good">Nobody has a developer account yet.</p>}
          {data.items.map((i) => <DevCard key={`${i.id}-${i.off ? 'off' : 'on'}`} item={i} reasons={data.reasons} onChange={setData} announce={announce} />)}
          {data.steps.length ? (
            <details>
              <summary>What happened</summary>
              <ul>
                {data.steps.map((s, k) => (
                  <li key={k}>
                    {s.did === 'on' ? 'Switched on' : 'Switched off'}
                    {s.reason ? `: ${inside(REASON[s.reason])}` : ''}
                    {s.by ? <>, <Name name={s.by} /></> : null}
                    <span className="muted break">{`, ${when(s.at)}, account ${s.id}`}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}

function DevCard({ item: i, reasons, onChange, announce }: { item: Item; reasons: DevReason[]; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [saying, setSaying] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (on: boolean) => {
    if (!on && !reason) return setProblem('Choose the reason. They read it.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/yuhdev/${encodeURIComponent(i.id)}`, { on, ...(on ? {} : { reason, note }) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(on ? 'Switched on. Its keys work again.' : 'Switched off. Its keys stopped at once, and they get a notice.');
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`}>{i.business ? <bdi>{i.business}</bdi> : i.person ? <Name name={i.person} /> : 'Someone whose account is gone'}</h2>
        <p className="muted">
          {i.business && i.person ? <>opened by <Name name={i.person} />, </> : null}
          {i.country ? `${place(i.country)}, ` : ''}
          {`since ${when(i.since)}`}
        </p>
      </div>
      <p dir="auto" style={{ whiteSpace: 'pre-line' }}>{breakable(i.what)}</p>
      <p className="muted">{`${ecosystemNames.dev[i.tier]}. This month: ${n(i.calls, 'call', 'calls')}, ${n(i.chars, 'character', 'characters')} translated. ${n(i.keys, 'live key', 'live keys')}.`}</p>
      {i.off ? <p className="message attention">{`Switched off: ${inside(REASON[i.off.reason])}.${i.off.note ? ` They read: ${i.off.note}` : ''}`}</p> : null}
      {!i.canAct ? (
        <p className="muted">This is you, so someone else decides.</p>
      ) : (
        <>
          {saying ? (
            <>
              <div className="field">
                <label htmlFor={`${uid}-r`}>Reason (they read this)</label>
                <select id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)}>
                  <option value="">Choose one</option>
                  {[...reasons].sort((a, b) => REASON[a].localeCompare(REASON[b])).map((r) => (
                    <option key={r} value={r}>
                      {REASON[r]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${uid}-n`}>A few words for them, if it helps</label>
                <textarea id={`${uid}-n`} rows={3} dir="auto" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            </>
          ) : null}
          {problem ? (
            <p className="error" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="row">
            {i.off ? (
              <button type="button" className="button primary" disabled={busy} onClick={() => void act(true)}>
                Switch on again
              </button>
            ) : (
              <>
                <button type="button" className={saying ? 'button primary' : 'button secondary'} disabled={busy} onClick={() => (saying ? void act(false) : setSaying(true))}>
                  Switch off
                </button>
                {saying ? (
                  <button type="button" className="button secondary" disabled={busy} onClick={() => { setSaying(false); setProblem(''); }}>
                    Cancel
                  </button>
                ) : null}
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
