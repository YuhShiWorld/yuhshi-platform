'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { status as S, STATUS_PARTS, statusLine, type StatusNote, type StatusNow, type StatusPart } from '@yuhshi/registers/status';
import { call } from '../lib/api';

/** yuhshi.com/status (registers/status.v1.json): what the clock sees, and the notes people read. A line once shown is never changed. */
const NAME = Object.fromEntries(STATUS_PARTS.map((p) => [p.id, p.name]));
const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const STATES = S.notes.states as (keyof typeof S.states)[];

export function StatusView({ announce }: { announce: (words: string) => void }) {
  const [now, setNow] = useState<StatusNow | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<{ status: StatusNow }>('GET', '/internal/v1/status');
    if (r.ok) setNow(r.status);
    else setError(r.message);
  }, []);
  useEffect(() => void load(), [load]);
  const send = async (path: string, body: object, said: string): Promise<string | null> => {
    const r = await call<{ status: StatusNow }>('POST', path, body);
    if (!r.ok) return r.message;
    setNow(r.status);
    announce(said);
    return null;
  };
  const open = now?.notes.filter((n) => !n.ended) ?? [];
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">Status page</h1>
        <p className="muted">What everyone can read on yuhshi.com/status. YuhShi looks at the first three parts itself, every minute.</p>
      </div>
      {error ? <div className="message attention" role="alert"><p>{error}</p><button type="button" className="button secondary" onClick={() => void load()}>Try again</button></div> : !now ? <p role="status" className="muted">Loading</p> : (
        <>
          <div className="card review stack" data-part="card">
            <p><strong>{statusLine(now.parts)}</strong></p>
            {now.parts.map((p) => <p key={p.id}>{NAME[p.id]}: {S.states[p.state]}{p.since ? <span className="muted"> · since {when(p.since)}</span> : null}</p>)}
          </div>
          {open.map((n) => <OpenNote key={n.id} n={n} send={send} />)}
          <NewNote send={send} />
        </>
      )}
    </div>
  );
}

type Send = (path: string, body: object, said: string) => Promise<string | null>;

function OpenNote({ n, send }: { n: StatusNote; send: Send }) {
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState('');
  const id = useId();
  const go = async (end: boolean) => {
    const no = await send(`/internal/v1/status/notes/${n.id}`, { words, end }, end ? 'The note has ended.' : 'People can read it now.');
    setProblem(no ?? '');
    if (!no) setWords('');
  };
  return (
    <div className="card review stack" data-part="card">
      <p><strong>{n.parts.map((p) => NAME[p]).join(', ')}</strong><span className="muted"> · {S.states[n.state]}</span></p>
      {n.words.map((w) => <p key={w.at}>{w.words} <span className="muted">{when(w.at)}</span></p>)}
      <div className="field">
        <label htmlFor={id}>One more line</label>
        <textarea id={id} value={words} maxLength={S.notes.wordsMax} rows={3} onChange={(e) => setWords(e.target.value)} aria-invalid={!!problem} aria-describedby={problem ? `${id}-p` : undefined} />
        {problem ? <p id={`${id}-p`} role="alert" className="message attention">{problem}</p> : null}
      </div>
      <div className="row">
        <button type="button" className="button primary" onClick={() => void go(false)}>Show this line</button>
        <button type="button" className="button secondary" onClick={() => void go(true)}>Show it and end the note</button>
      </div>
    </div>
  );
}

function NewNote({ send }: { send: Send }) {
  const [parts, setParts] = useState<StatusPart[]>([]);
  const [state, setState] = useState('');
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState('');
  const id = useId();
  const go = async () => {
    const no = await send('/internal/v1/status/notes', { parts, state, words }, 'People can read it now.');
    setProblem(no ?? '');
    if (!no) {
      setParts([]);
      setState('');
      setWords('');
    }
  };
  return (
    <div className="card review stack" data-part="card">
      <h2>Write a note</h2>
      <fieldset className="picker">
        <legend>What it is about</legend>
        {STATUS_PARTS.map((p) => (
          <label key={p.id} className="check">
            <input type="checkbox" checked={parts.includes(p.id)} onChange={(e) => setParts((v) => (e.target.checked ? [...v, p.id] : v.filter((x) => x !== p.id)))} /> {p.name}
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor={`${id}-s`}>How it is</label>
        <select id={`${id}-s`} value={state} onChange={(e) => setState(e.target.value)}>
          <option value="">Choose</option>
          {STATES.map((s) => <option key={s} value={s}>{S.states[s]}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}-w`}>What people notice, in plain words</label>
        <textarea id={`${id}-w`} value={words} maxLength={S.notes.wordsMax} rows={3} onChange={(e) => setWords(e.target.value)} />
        <p className="muted">Don’t promise a time, and don’t say who or what caused it.</p>
      </div>
      {problem ? <p role="alert" className="message attention">{problem}</p> : null}
      <button type="button" className="button primary" onClick={() => void go()}>Show it to everyone</button>
    </div>
  );
}
