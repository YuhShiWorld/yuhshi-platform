'use client';

import { Fragment, useCallback, useEffect, useId, useState } from 'react';
import { call } from '../lib/api';

/**
 * Welcome Circle (registers/welcome-circle.v1.json safety): who asks to join, who is on hold after a report, and who
 * welcomes people. Someone decides, never about themselves, and says why. No totals.
 */
type Person = { userId: string; username: string | null; state: 'asked' | 'active' | 'paused' | 'stopped'; held: boolean; note: string | null; country: string | null; languages: string[]; askedAt: string | null; reports: string[]; reason: string | null };
type Board = { people: Person[] };
type Step = 'accept' | 'decline' | 'stop' | 'again';
const SAYS = { asked: 'Asks to join', active: 'Welcomes people', paused: 'Paused by themselves', stopped: 'Ended' } as const;
const DONE: Record<Step, string> = { accept: 'Accepted. They were told.', decline: 'Declined. They were told why.', stop: 'Ended. They were told why.', again: 'They can welcome people again. They were told.' };
const LABEL: Record<Step, string> = { accept: 'Accept', decline: 'Decline…', stop: 'End their place…', again: 'Let them welcome again…' };

function Card({ x, act }: { x: Person; act: (id: string, step: Step, reason: string) => Promise<string | null> }) {
  const id = useId();
  const [step, setStep] = useState<Step | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const run = async (s: Step) => {
    if (s !== 'accept' && !reason.trim()) return setProblem('Say why.');
    setBusy(true);
    setProblem((await act(x.userId, s, reason)) ?? '');
    setBusy(false);
  };
  const steps: Step[] = x.state === 'asked' ? ['accept', 'decline'] : x.state === 'stopped' ? ['again'] : x.held ? ['again', 'stop'] : ['stop'];
  const name = x.username ? `@${x.username}` : 'No username';
  return (
    <li className="card review stack" data-part="card">
      <h2><bdi>{name.split(/(?<=[._])/).map((part, n) => <Fragment key={n}>{n ? <wbr /> : null}{part}</Fragment>)}</bdi></h2>
      <p>{x.held ? 'On hold after a report' : SAYS[x.state]}{x.country ? ` · ${new Intl.DisplayNames('en', { type: 'region' }).of(x.country)}` : ''}</p>
      {x.askedAt ? <p className="muted">Asked {new Date(x.askedAt).toLocaleString('en-GB', { timeZone: 'UTC' })} UTC</p> : null}
      {x.note ? <p dir="auto">{x.note}</p> : null}
      {x.reports.length ? <p>Open reports: {x.reports.join(', ')}. Read them in Safety first.</p> : null}
      {x.reason ? <p className="muted">Reason given: {x.reason}</p> : null}
      {step ? <div className="field"><label htmlFor={id}>Why{step === 'again' ? ' (kept for the team)' : ' (they read this)'}</label><textarea id={id} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></div> : null}
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      <div className="row">
        {step ? (
          <>
            <button type="button" className={`button ${step === 'again' ? 'primary' : 'danger'}`} disabled={busy} onClick={() => void run(step)}>{LABEL[step].replace('…', '')}</button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => { setStep(null); setProblem(''); }}>Cancel</button>
          </>
        ) : steps.map((s) => <button key={s} type="button" className={`button ${s === 'accept' ? 'primary' : 'secondary'}`} disabled={busy} onClick={() => (s === 'accept' ? void run(s) : setStep(s))}>{LABEL[s]}</button>)}
      </div>
    </li>
  );
}

export function WelcomeCircleView({ announce }: { announce: (words: string) => void }) {
  const [b, setB] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Board>('GET', '/internal/v1/welcome-circle');
    if (r.ok) setB(r);
    else setError(r.message);
  }, []);
  useEffect(() => void load(), [load]);
  const act = async (id: string, step: Step, reason: string) => {
    const r = await call<Board>('POST', `/internal/v1/welcome-circle/${id}`, { step, reason });
    if (!r.ok) return r.message;
    setB(r);
    announce(DONE[step]);
    return null;
  };
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">Welcome circle</h1>
        <p className="muted">Volunteers who welcome new people with a first YuhShi. Everyone here has read the rules and answered the questions about them. A new report puts someone on hold until you have looked.</p>
      </div>
      {error ? <div className="message attention" role="alert"><p>{error}</p><button type="button" className="button secondary" onClick={() => void load()}>Try again</button></div>
        : !b ? <p role="status" className="muted">Loading</p>
        : b.people.length ? <ul className="cards" aria-label="Volunteers">{b.people.map((x) => <Card key={`${x.userId}-${x.state}-${x.held}`} x={x} act={act} />)}</ul>
        : <div className="empty" data-part="card"><p><strong>Nobody has asked yet.</strong></p><p>People who would like to welcome others show here.</p></div>}
    </div>
  );
}
