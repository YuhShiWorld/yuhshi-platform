'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { safety } from '@yuhshi/registers';
import { exhibitions as R } from '@yuhshi/registers/exhibitions';
import { call } from '../lib/api';
import { breakable } from './CasesView';
import { Go } from './Go';

/** Exhibitions (registers/exhibitions.v1.json): each one is read here before anyone sees it, and again when it changes or people report it. */
type Work = { id: string; title: string; part: string; about: string; label: string; by: string | null; pictures: string[] };
type Item = { id: string; at: string; waiting: boolean; changed: boolean; title: string; about: string; opens: string; closes: string | null; onSite: boolean; owner: string | null; canAct: boolean; works: Work[]; reports: Array<{ reason: string; note: string | null }> };
type Loaded = { items: Item[]; steps: Array<{ did: keyof typeof DID; title: string | null; reason: string | null; by: string | null; at: string }> };
type Did = 'approve' | 'return' | 'keep' | 'take-down';
const DID = { approve: 'Approved', return: 'Sent back', keep: 'Reported, and fine', 'take-down': 'Closed' } as const;
const REASON: Record<string, string> = { contact: 'Shares contact details, links or other apps', misleading: 'Isn’t true, or could mislead people', 'not-theirs': 'Uses someone else’s work, name or brand', unclear: 'We can’t tell what it is', unkind: 'Breaks the Community Guidelines' };
const day = (d: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(d.length === 10 ? `${d}T12:00:00Z` : d));
const Name = ({ name }: { name: string }) => <span dir="ltr" className="break">{breakable(`@${name}`)}</span>;

export function ExhibitionsView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/exhibitions');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => void load(), [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1>Exhibitions</h1>
        <p className="muted">Read each one before anyone sees it: the words, every label and every picture. Answer within 24 hours.</p>
      </div>
      {error ? <div className="message attention" role="alert"><p>{error}</p><button type="button" className="button secondary" onClick={() => void load()}>Try again</button></div> : !data ? <p role="status" className="muted">Loading</p> : (
        <>
          {data.items.length ? null : <p className="message good">Nothing needs you.</p>}
          {data.items.map((x) => <One key={`${x.id}-${x.at}-${x.waiting}`} x={x} onChange={setData} announce={announce} reload={load} />)}
          {data.steps.length ? (
            <details>
              <summary>What happened</summary>
              <ul>{data.steps.map((s, n) => <li key={n}>{DID[s.did]}: <bdi>{s.title ?? 'deleted since'}</bdi>{s.reason ? ` (${(REASON[s.reason] ?? s.reason).toLowerCase()})` : ''}{s.by ? <>, <Name name={s.by} /></> : null}<span className="muted">, {day(s.at)}</span></li>)}</ul>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}

function One({ x, onChange, announce, reload }: { x: Item; onChange: (d: Loaded) => void; announce: (words: string) => void; reload: () => Promise<void> }) {
  const id = useId();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [saying, setSaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const act = async (did: Did, said: string) => {
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/exhibitions/${encodeURIComponent(x.id)}`, { did, at: x.at, reason, note });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(said);
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${id}-h`}>
      <div>
        <h2 id={`${id}-h`} dir="auto">{x.title}</h2>
        <p className="muted">{x.waiting ? (x.changed ? 'Changed. Visitors still see the one approved before' : 'New') : 'Open, and reported'}{x.owner ? <>, by <Name name={x.owner} /></> : null}. {`From ${day(x.opens)}${x.closes ? ` to ${day(x.closes)}` : ''}. ${x.onSite ? 'On YuhShi and yuhshi.com.' : 'On YuhShi.'}`}</p>
      </div>
      <p dir="auto" style={{ whiteSpace: 'pre-line' }}>{x.about}</p>
      <ol className="stack">
        {x.works.map((k) => (
          <li key={k.id}>
            <p dir="auto"><strong>{k.title}</strong></p>
            <p className="muted">{k.by ? <Name name={k.by} /> : null}{k.part ? <> · <bdi>{k.part}</bdi></> : null}</p>
            {k.label ? <p dir="auto">Label: {k.label}</p> : <p className="muted">No label</p>}
            {k.about ? <p dir="auto" className="muted">{k.about}</p> : null}
            <div className="row">{k.pictures.map((p, n) => <img key={p} src={`/internal/v1/exhibitions/pictures/${encodeURIComponent(p)}`} alt={`${k.title}, picture ${n + 1} of ${k.pictures.length}`} loading="lazy" style={{ maxWidth: 'min(100%, 20rem)', height: 'auto', borderRadius: 'var(--yh-card-radius)' }} />)}</div>
          </li>
        ))}
      </ol>
      {x.reports.length ? (
        <div className="message attention">
          <p>Reported:</p>
          <ul>{x.reports.map((r, n) => <li key={n} dir="auto">{safety.reasons.find((y) => y.id === r.reason)?.words.en ?? r.reason}{r.note ? `: ${r.note}` : ''}</li>)}</ul>
        </div>
      ) : null}
      {!x.canAct ? <p className="muted">You are in this exhibition, so someone else decides.</p> : (
        <>
          {saying ? (
            <>
              <div className="field">
                <label htmlFor={`${id}-r`}>Reason (the curator reads this)</label>
                <select id={`${id}-r`} value={reason} onChange={(e) => setReason(e.target.value)}>
                  <option value="">Choose one</option>
                  {[...R.reasons].sort((a, b) => REASON[a]!.localeCompare(REASON[b]!)).map((r) => <option key={r} value={r}>{REASON[r]}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${id}-n`}>What to change (optional, the curator reads this)</label>
                <input id={`${id}-n`} value={note} maxLength={R.words.noteMax} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
              </div>
            </>
          ) : null}
          {problem ? <div className="message attention" role="alert"><p>{problem}</p><button type="button" className="button secondary" onClick={() => void reload()}>Load it again</button></div> : null}
          <div className="row">
            {saying ? <Go busy={busy} needs={[[reason !== '', 'Choose the reason.', `${id}-r`]]} onClick={() => void act(x.waiting ? 'return' : 'take-down', x.waiting ? 'Sent back.' : 'Closed. The curator gets a notice.')}>{x.waiting ? 'Send back' : 'Close it'}</Go> : <Go busy={busy} needs={[]} onClick={() => void act(x.waiting ? 'approve' : 'keep', x.waiting ? 'Approved.' : 'It stays open.')}>{x.waiting ? 'Approve' : 'It’s fine'}</Go>}
            <button type="button" className="button secondary" disabled={busy} onClick={() => { setSaying(!saying); setProblem(''); }}>{saying ? 'Cancel' : x.waiting ? 'Something to change' : 'Close it'}</button>
          </div>
        </>
      )}
    </section>
  );
}
