'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { halfName, reportChecks, transparency as R, type Figures, type Shown } from '@yuhshi/registers/transparency';
import { stops } from '@yuhshi/registers/checks';
import { call } from '../lib/api';
import { breakable } from './CasesView';
import { Checks } from './Checks';
import { Go } from './Go';

/** The twice-yearly report on yuhshi.com/transparency (registers/transparency.v1.json): the figures count themselves, one person writes, another approves. */
type Item = { half: string; by: string; words: string; why: string; state: 'draft' | 'review' | 'approved'; at: string; shownAt: string | null; changedAt: string | null; figures: Figures; tables: Shown[]; mine: boolean };
type Loaded = { now: { half: string; by: string }; items: Item[]; steps: { half: string; did: keyof typeof DID; note: string | null; by: string | null; at: string }[] };
const DID = { save: 'Saved', send: 'Sent for approval', approve: 'Approved', return: 'Sent back' } as const;
const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(iso));

export function TransparencyView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/transparency');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => void load(), [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">Transparency reports</h1>
        <p className="muted">Twice a year on yuhshi.com. The figures count themselves; you write the words round them.</p>
      </div>
      {error ? <div className="message attention" role="alert"><p>{error}</p><button type="button" className="button secondary" onClick={() => void load()}>Try again</button></div> : !data ? <p role="status" className="muted">Loading</p> : (
        <>
          <p className="message good">Counting now: {halfName(data.now.half)}. That report comes by {day(data.now.by)}.</p>
          {data.items.map((i) => <OneReport key={`${i.half}-${i.at}`} i={i} onChange={setData} announce={announce} reload={load} />)}
          {data.steps.length ? (
            <details>
              <summary>What was done</summary>
              <ul>{data.steps.map((s, n) => <li key={n}>{DID[s.did]}: {halfName(s.half)}{s.note ? ` (${s.note})` : ''}{s.by ? <>, <span dir="ltr" className="break">{breakable(`@${s.by}`)}</span></> : null}<span className="muted">, {day(s.at)}</span></li>)}</ul>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}

function OneReport({ i, onChange, announce, reload }: { i: Item; onChange: (d: Loaded) => void; announce: (words: string) => void; reload: () => Promise<void> }) {
  const id = useId();
  const [words, setWords] = useState(i.words);
  const [why, setWhy] = useState(i.why);
  const [note, setNote] = useState('');
  const [seen, setSeen] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const again = i.shownAt !== null;
  const reviewer = i.state === 'review' && !i.mine;
  const checks = reportChecks(words, why, again, i.figures);
  const act = async (did: keyof typeof DID, said: string) => {
    if (did === 'send' && stops(checks, seen).length) return setTried(true);
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/transparency/${i.half}`, { did, at: i.at, note, seen, ...(did === 'save' || did === 'send' ? { words, why } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(said);
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>{halfName(i.half)}</h2>
      <p className="muted">{i.state === 'review' ? (reviewer ? 'Waiting for a second person. You can approve it.' : 'Waiting for someone else: not who wrote it, and not who sent it.') : i.state === 'approved' ? `On yuhshi.com since ${day(i.shownAt!)}` : again ? 'On yuhshi.com, with new words not approved yet' : `Draft. It has to be out by ${day(i.by)}.`}</p>
      <details>
        <summary>The figures, as people read them</summary>
        {i.tables.map((t) => (
          <div key={t.id}>
            <h3>{t.title}</h3>
            {t.lines.length ? <ul>{t.lines.map((l) => <li key={l.name}>{l.name}: {l.n ?? `fewer than ${R.hideUnder}`}</li>)}</ul> : <p className="muted">None in these months.</p>}
          </div>
        ))}
      </details>
      <div className="field">
        <label htmlFor={`${id}-words`}>What stood out, and what YuhShi changed</label>
        <textarea id={`${id}-words`} rows={8} value={words} maxLength={R.words.max} readOnly={reviewer} onChange={(e) => setWords(e.target.value)} />
        <p className="muted">Never a name, a username or a country.</p>
      </div>
      {again && i.state !== 'approved' || (again && words !== i.words) ? (
        <div className="field">
          <label htmlFor={`${id}-why`}>What was corrected</label>
          <input id={`${id}-why`} value={why} maxLength={R.words.why.max} readOnly={reviewer} onChange={(e) => setWhy(e.target.value)} autoComplete="off" />
          <p className="muted">People read this above the report.</p>
        </div>
      ) : null}
      {reviewer ? (
        <div className="field">
          <label htmlFor={`${id}-note`}>What to change, to send it back</label>
          <input id={`${id}-note`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
        </div>
      ) : tried || checks.some((c) => c.level === 'attention') ? <Checks checks={tried ? checks : checks.filter((c) => c.level !== 'error')} seen={seen} onSeen={setSeen} tried={tried} idOf={(f) => `${id}-${f}`} /> : null}
      {problem ? <div className="message attention" role="alert"><p>{problem}</p><button type="button" className="button secondary" onClick={() => void reload()}>Load it again</button></div> : null}
      <div className="row">
        {reviewer ? (
          <>
            <Go busy={busy} needs={[]} onClick={() => void act('approve', 'Approved. Everyone can read it now.')}>Approve</Go>
            <Go busy={busy} look="secondary" needs={[[note.trim() !== '', 'Say what to change.', `${id}-note`]]} onClick={() => void act('return', 'Sent back.')}>Send back</Go>
          </>
        ) : (
          <>
            {i.state === 'review' ? null : <button type="button" className="button primary" disabled={busy} onClick={() => void act('send', 'Sent. A second person approves it.')}>Send for approval</button>}
            {words !== i.words || why !== i.why ? <button type="button" className="button secondary" disabled={busy} onClick={() => void act('save', 'Saved.')}>Save</button> : null}
          </>
        )}
      </div>
    </section>
  );
}
