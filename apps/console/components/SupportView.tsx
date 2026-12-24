'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { support as S } from '@yuhshi/registers/support';
import { call } from '../lib/api';

/**
 * YuhSupport's desk (registers/support.v1.json; build session M1): the people waiting, the most urgent first, one
 * conversation at a time, and "I'm here", which opens live help only while this page is open. Every opening is logged.
 */
type State = 'open' | 'answered' | 'closed';
type Listed = { id: string; number: string; topic: string; lang: string; urgent: boolean; signedIn: boolean; at: string };
type Desk = { here: boolean; totals: Partial<Record<State, number>>; rating: { cases: number; mean: number } | null; cases: Listed[] };
type Msg = { id: string; staff: boolean; you: boolean; words: string; translated: string | null; photo: string | null; at: string; sign?: 'sent' | 'received' | 'read' };
type Open = { id: string; number: string; topic: string; lang: string; urgent: boolean; state: State; stars: number | null; details: Record<string, string>; username: string | null; signedIn: boolean; writing: boolean; translates: boolean; cart: boolean; messages: Msg[] };
const STATES: Record<State, string> = { open: 'Waiting', answered: 'Answered', closed: 'Closed' };
const TOPICS: Record<string, string> = { accessibility: 'Accessibility', account: 'Account and signing in', calls: 'Calls and lives', cart: 'YuhCart', learning: 'Lessons and learning', market: 'YuhMarket', payments: 'Plans and payments', privacy: 'Privacy and their data', videos: 'Videos and YuhYarns', other: 'Something else' };
const SIGNS = { sent: 'Sent', received: 'Received', read: 'Read' };
const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const language = (code: string) => new Intl.DisplayNames('en', { type: 'language' }).of(code) ?? code;

export function SupportView({ announce }: { announce: (words: string) => void }) {
  const [state, setState] = useState<State>('open');
  const [desk, setDesk] = useState<Desk | null>(null);
  const [here, setHere] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const r = await call<Desk>('GET', `/internal/v1/support?state=${state}`);
    if (r.ok) setDesk(r);
    setError(r.ok ? '' : r.message);
  }, [state]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [load]);
  // Live help stays open only while this page says so; closing it, or losing the connection, closes live help.
  useEffect(() => {
    if (!here) return;
    const beat = () => void call('POST', '/internal/v1/support/here', { on: true });
    beat();
    const t = setInterval(beat, S.live.beatSeconds * 1000);
    return () => {
      clearInterval(t);
      void call('POST', '/internal/v1/support/here', { on: false });
    };
  }, [here]);
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">YuhSupport</h1>
        <p className="muted">People who wrote to YuhShi. They see “YuhSupport” and the YuhShi emblem, never your name or picture. Opening a case is logged. Never ask for a password, a code or a card number.</p>
      </div>
      <div className="card review stack-sm" data-part="card">
        <p><strong>Live help is {here ? 'open' : 'closed'}</strong></p>
        <p className="muted">{here ? 'People are told that a person is here now. Keep this page open.' : 'People are told that nobody is here right now, and can leave a message.'}</p>
        <div><button type="button" className={`button ${here ? 'secondary' : 'primary'}`} aria-pressed={here} onClick={() => { setHere(!here); announce(here ? 'Live help is closed.' : 'Live help is open.'); }}>{here ? 'I’m leaving' : 'I’m here'}</button></div>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : null}
      {openId ? <CaseCard key={openId} id={openId} announce={announce} onBack={() => { setOpenId(null); void load(); }} /> : (
        <section className="stack-sm" aria-labelledby="support-list">
          <h2 id="support-list">Conversations</h2>
          <div className="row" role="group" aria-label="Which conversations">
            {(Object.keys(STATES) as State[]).map((s) => <button key={s} type="button" className={`button ${s === state ? 'primary' : 'secondary'}`} aria-pressed={s === state} onClick={() => { setDesk(null); setState(s); }}>{STATES[s]}{desk?.totals[s] ? ` (${desk.totals[s]})` : ''}</button>)}
          </div>
          {desk?.rating ? <p className="muted">Rated {desk.rating.mean.toFixed(1)} of 5, from {desk.rating.cases} cases.</p> : null}
          {!desk ? (error ? null : <p role="status" className="muted">Loading</p>) : desk.cases.length ? (
            <ul className="cards">
              {desk.cases.map((c) => (
                <li key={c.id} className="card review stack-sm" data-part="card">
                  <p><strong>{TOPICS[c.topic]}</strong></p>
                  {c.urgent ? <p><span className="state attention">Someone may be in danger</span></p> : null}
                  <p className="muted">{c.number} · {language(c.lang)} · {when(c.at)}{c.signedIn ? '' : ' · not signed in'}</p>
                  <div><button type="button" className="button secondary" onClick={() => setOpenId(c.id)} aria-label={`Open ${c.number}`}>Open</button></div>
                </li>
              ))}
            </ul>
          ) : <div className="empty" data-part="card"><p><strong>{state === 'open' ? 'Nobody is waiting.' : 'Nothing here.'}</strong></p></div>}
        </section>
      )}
    </div>
  );
}

function CaseCard({ id, announce, onBack }: { id: string; announce: (words: string) => void; onBack: () => void }) {
  const field = useId();
  const [c, setC] = useState<Open | null>(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cart, setCart] = useState<Array<{ kind: string; title: string | null; qty: number; later: boolean }> | null>(null);
  const told = useRef(0);
  const load = useCallback(async () => {
    const r = await call<Open>('GET', `/internal/v1/support/${id}`);
    if (r.ok) setC(r);
    setError(r.ok ? '' : r.message);
  }, [id]);
  useEffect(() => {
    void load();
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), S.live.lookEverySeconds * 1000);
    return () => clearInterval(t);
  }, [load]);
  const step = async (path: string, body: object, said: string) => {
    setBusy(true);
    const r = await call('POST', `/internal/v1/support/${id}${path}`, body);
    setBusy(false);
    announce(r.ok ? said : r.message);
    setError(r.ok ? '' : r.message);
    if (r.ok) await load();
    return r.ok;
  };
  if (!c) return <div className="stack-sm">{error ? <p className="message attention" role="alert">{error}</p> : <p role="status" className="muted">Loading</p>}<div><button type="button" className="button secondary" onClick={onBack}>Back to conversations</button></div></div>;
  return (
    <section className="stack" aria-labelledby={`${field}-title`}>
      <div><button type="button" className="button secondary" onClick={onBack}>Back to conversations</button></div>
      <div className="card review stack" data-part="card">
        <div className="stack-sm">
          <h2 id={`${field}-title`}>{TOPICS[c.topic]}</h2>
          <p className="muted">{c.number} · {STATES[c.state]} · {language(c.lang)}{c.stars ? ` · rated ${c.stars} of 5` : ''}</p>
          {c.username ? <p className="muted">@{c.username.split(/(?<=[._])/).map((x, n) => <span key={n}>{n ? <wbr /> : null}{x}</span>)}</p> : null}
          {Object.keys(c.details).length ? <p className="muted">{Object.entries(c.details).map(([k, v]) => `${k}: ${v}`).join(' · ')}</p> : null}
        </div>
        {c.urgent ? <p className="message attention"><strong>Someone may be in danger.</strong> They were shown Get help now. If a person is being hurt or threatened, tell the safety team at once.</p> : null}
        {c.signedIn ? null : <p className="message attention"><strong>Not signed in.</strong> Nobody has checked who this is. Never change an account, or say whether one exists, on their word.</p>}
        <ul className="stack-sm" role="list" style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label="Messages">
          {c.messages.map((m) => (
            <li key={m.id} className={`message${m.staff ? ' good' : ''}`}>
              <p className="muted">{m.staff ? (m.you ? 'You' : 'Another staff member') : 'They wrote'} · {when(m.at)}{m.sign ? ` · ${SIGNS[m.sign]}` : ''}</p>
              {m.words ? <p dir="auto" style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{!m.staff && m.translated ? m.translated : m.words}</p> : null}
              {!m.staff && m.translated ? <p className="muted" dir="auto">Their own words: {m.words}</p> : null}
              {m.photo ? <img src={`/internal/v1/support/${c.id}/photos/${m.photo}`} alt="The picture they sent" style={{ maxInlineSize: '100%', borderRadius: 'var(--yh-card-radius)' }} /> : null}
            </li>
          ))}
        </ul>
        <p className="muted" role="status">{c.writing ? 'They are writing' : ''}</p>
        {c.cart && c.state !== 'closed' ? (
          cart ? <div><h3>Their YuhCart</h3><ul className="list" aria-label="Their YuhCart">{cart.length ? cart.map((i, n) => <li key={n}>{i.title ?? i.kind} × {i.qty}{i.later ? ' (saved for later)' : ''}</li>) : <li>Their YuhCart is empty.</li>}</ul></div>
            : <div><button type="button" className="button secondary" onClick={async () => { const r = await call<{ items: NonNullable<typeof cart> }>('GET', `/internal/v1/support/${id}/cart`); if (r.ok) setCart(r.items); else setError(r.message); }}>See their YuhCart (logged)</button></div>
        ) : null}
        <div className="field">
          <label htmlFor={`${field}-words`}>Your answer</label>
          <textarea id={`${field}-words`} rows={4} maxLength={S.words.maxChars} value={words} aria-describedby={`${field}-hint`} onChange={(e) => {
            setWords(e.target.value);
            if (Date.now() - told.current > 4000) { told.current = Date.now(); void call('POST', `/internal/v1/support/${id}/writing`, { on: true }); }
          }} />
          <p id={`${field}-hint`} className="muted">{c.lang === 'en' ? 'In plain, kind words.' : c.translates ? `Write in English. They read it in ${language(c.lang)}.` : `They write in ${language(c.lang)}. Translation isn’t connected yet, so answer in ${language(c.lang)} if you can.`}</p>
        </div>
        {error ? <p className="message attention" role="alert">{error}</p> : null}
        <div className="row">
          <button type="button" className="button primary" disabled={busy || !words.trim()} onClick={async () => { if (await step('/messages', { words }, 'Sent.')) setWords(''); }}>Send</button>
          {c.state === 'answered' ? <button type="button" className="button secondary" disabled={busy} onClick={() => void step('/close', {}, 'Closed. It opens again if they write.')}>Close</button> : null}
        </div>
      </div>
    </section>
  );
}
