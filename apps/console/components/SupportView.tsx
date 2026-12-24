'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { support as S } from '@yuhshi/registers/support';
import { call } from '../lib/api';

/**
 * YuhSupport's desk (registers/support.v1.json; build session M1): the people waiting, the most urgent first, one
 * conversation at a time, and "I'm here", which opens live help only while this page is open. Every opening is logged.
 */
type State = 'open' | 'answered' | 'closed';
/** The three states in their order (steps), then the cases taken by you and those rated low to look at again. */
type View = State | 'mine' | 'low';
type Taken = 'you' | 'other' | null;
type Listed = { id: string; number: string; topic: string; lang: string; urgent: boolean; signedIn: boolean; state: State; at: string; taken: Taken; stars: number | null };
type Desk = { here: boolean; totals: Partial<Record<State | 'mine', number>>; rating: { cases: number; mean: number } | null; cases: Listed[] };
type Group = Array<{ id: string; n: number }>;
type Totals = { days: number; waiting: number; urgent: number; untaken: number; oldestMinutes: number | null; firstAnswerMinutes: number | null; opened: number; solvedByAssist: number; byTopic: Group; byLang: Group; byCountry: Group };
type Note = { id: string; you: boolean; words: string; at: string };
type Linked = { id: string; number: string; state: State; why: 'follows' | 'followed' | 'joined' };
type Reply = { id: string; fits: boolean; question: string; words: string; theirs: string | null };
type Msg = { id: string; staff: boolean; you: boolean; words: string; translated: string | null; photo: string | null; at: string; sign?: 'sent' | 'received' | 'read' };
type Open = { id: string; number: string; topic: string; lang: string; urgent: boolean; state: State; stars: number | null; details: Record<string, string>; username: string | null; signedIn: boolean; writing: boolean; translates: boolean; cart: boolean; taken: Taken; mergedInto: string | null; solvedBy: string | null; notes: Note[]; linked: Linked[]; joinable: Array<{ id: string; number: string; topic: string }>; messages: Msg[] };
const STATES: Record<State, string> = { open: 'Waiting', answered: 'Answered', closed: 'Closed' };
const VIEWS: Record<View, string> = { ...STATES, mine: 'Taken by you', low: 'Rated low' };
const TAKEN = { you: 'Taken by you', other: 'Taken by someone else' };
const LINKS = { follows: 'Follows', followed: 'Followed by', joined: 'Joined into this' };
const minutes = (m: number) => (m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`);
const country = (code: string) => new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code;
const TOPICS: Record<string, string> = { accessibility: 'Accessibility', account: 'Account and signing in', calls: 'Calls and lives', cart: 'YuhCart', learning: 'Lessons and learning', market: 'YuhMarket', payments: 'Plans and payments', privacy: 'Privacy and their data', videos: 'Videos and YuhYarns', other: 'Something else' };
const SIGNS = { sent: 'Sent', received: 'Received', read: 'Read' };
const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const language = (code: string) => new Intl.DisplayNames('en', { type: 'language' }).of(code) ?? code;

export function SupportView({ announce }: { announce: (words: string) => void }) {
  const [state, setState] = useState<View>('open');
  const [desk, setDesk] = useState<Desk | null>(null);
  const [here, setHere] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const r = await call<Desk>('GET', state === 'mine' || state === 'low' ? `/internal/v1/support?view=${state}` : `/internal/v1/support?state=${state}`);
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
      {openId ? <CaseCard key={openId} id={openId} announce={announce} onOpen={setOpenId} onBack={() => { setOpenId(null); void load(); }} /> : (
        <>
        <TotalsCard />
        <section className="stack-sm" aria-labelledby="support-list">
          <h2 id="support-list">Conversations</h2>
          <div className="row" role="group" aria-label="Which conversations">
            {(Object.keys(VIEWS) as View[]).map((s) => <button key={s} type="button" className={`button ${s === state ? 'primary' : 'secondary'}`} aria-pressed={s === state} onClick={() => { setDesk(null); setState(s); }}>{VIEWS[s]}{s !== 'low' && desk?.totals[s] ? ` (${desk.totals[s]})` : ''}</button>)}
          </div>
          {desk?.rating ? <p className="muted">Rated {desk.rating.mean.toFixed(1)} of 5, from {desk.rating.cases} cases.</p> : null}
          {!desk ? (error ? null : <p role="status" className="muted">Loading</p>) : desk.cases.length ? (
            <ul className="cards">
              {desk.cases.map((c) => (
                <li key={c.id} className="card review stack-sm" data-part="card">
                  <p><strong>{TOPICS[c.topic]}</strong></p>
                  {c.urgent ? <p><span className="state attention">Someone may be in danger</span></p> : null}
                  <p className="muted">{[c.number, state === 'mine' || state === 'low' ? STATES[c.state] : null, language(c.lang), when(c.at), c.signedIn ? null : 'not signed in', c.taken ? TAKEN[c.taken] : null, c.stars ? `rated ${c.stars} of 5` : null].filter(Boolean).join(' · ')}</p>
                  <div><button type="button" className="button secondary" onClick={() => setOpenId(c.id)} aria-label={`Open ${c.number}`}>Open</button></div>
                </li>
              ))}
            </ul>
          ) : <div className="empty" data-part="card"><p><strong>{state === 'open' ? 'Nobody is waiting.' : state === 'mine' ? 'You haven’t taken any case.' : state === 'low' ? 'No low ratings.' : 'Nothing here.'}</strong></p></div>}
        </section>
        </>
      )}
    </div>
  );
}

/** How the desk is doing (registers/support.v1.json desk.totals): never per staff member, small groups as Other. */
function TotalsCard() {
  const [t, setT] = useState<Totals | null>(null);
  useEffect(() => {
    const look = async () => { const r = await call<Totals>('GET', '/internal/v1/support/totals'); if (r.ok) setT(r); };
    void look();
    const timer = setInterval(() => void look(), 60_000);
    return () => clearInterval(timer);
  }, []);
  if (!t) return null;
  const list = (g: Group, name: (id: string) => string) => g.map((x) => `${x.id === 'other' ? 'Other' : name(x.id)} ${x.n}`).join(' · ');
  return (
    <section className="card review stack-sm" data-part="card" aria-labelledby="support-totals">
      <h2 id="support-totals">How the desk is doing</h2>
      <p><strong>{t.waiting ? `${t.waiting} waiting` : 'Nobody is waiting'}</strong>{t.waiting ? ` · ${t.untaken} not taken${t.urgent ? ` · ${t.urgent} may be in danger` : ''}${t.oldestMinutes !== null ? ` · longest ${minutes(t.oldestMinutes)}` : ''}` : ''}</p>
      {t.waiting ? <p className="muted">{list(t.byTopic, (id) => TOPICS[id] ?? id)}</p> : null}
      {t.waiting ? <p className="muted">{list(t.byLang, language)}</p> : null}
      {t.byCountry.length && t.waiting ? <p className="muted">{list(t.byCountry, country)}</p> : null}
      <p className="muted">Last {t.days} days: {t.opened} cases{t.firstAnswerMinutes !== null ? `, first answer usually within ${minutes(t.firstAnswerMinutes)}` : ''}, {t.solvedByAssist} solved by YuhAssist’s answer. Only for us: people are never promised a time.</p>
    </section>
  );
}

function CaseCard({ id, announce, onBack, onOpen }: { id: string; announce: (words: string) => void; onBack: () => void; onOpen: (id: string) => void }) {
  const field = useId();
  const [c, setC] = useState<Open | null>(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cart, setCart] = useState<Array<{ kind: string; title: string | null; qty: number; later: boolean }> | null>(null);
  const [note, setNote] = useState('');
  const [replies, setReplies] = useState<{ lang: string; replies: Reply[] } | null>(null);
  const [saved, setSaved] = useState('');
  const [join, setJoin] = useState('');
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
  // Saved replies, YuhAssist's choice for their words first, then A–Z.
  useEffect(() => {
    void call<{ lang: string; replies: Reply[] }>('GET', `/internal/v1/support/${id}/replies`).then((r) => r.ok && setReplies(r));
  }, [id]);
  const step = async (path: string, body: object, said: string) => {
    setBusy(true);
    const r = await call('POST', `/internal/v1/support/${id}${path}`, body);
    setBusy(false);
    announce(r.ok ? said : r.message);
    setError(r.ok ? '' : r.message);
    if (r.ok) await load();
    return r.ok;
  };
  const other = c?.taken === 'other';
  const useReply = (rid: string) => {
    setSaved(rid);
    const r = replies?.replies.find((x) => x.id === rid);
    if (!r || !c) return;
    // In English when translation is connected (they read it in their language); otherwise in theirs.
    setWords((w) => [w.trim(), c.translates || c.lang === 'en' || !r.theirs ? r.words : r.theirs].filter(Boolean).join('\n\n'));
    announce('The saved reply is in your answer. Read it and change it before you send it.');
  };
  if (!c) return <div className="stack-sm">{error ? <p className="message attention" role="alert">{error}</p> : <p role="status" className="muted">Loading</p>}<div><button type="button" className="button secondary" onClick={onBack}>Back to conversations</button></div></div>;
  return (
    <section className="stack" aria-labelledby={`${field}-title`}>
      <div><button type="button" className="button secondary" onClick={onBack}>Back to conversations</button></div>
      <div className="card review stack" data-part="card">
        <div className="stack-sm">
          <h2 id={`${field}-title`}>{TOPICS[c.topic]}</h2>
          <p className="muted">{[c.number, STATES[c.state], language(c.lang), c.stars ? `rated ${c.stars} of 5` : null, c.solvedBy === 'assist' ? 'solved by YuhAssist’s answer' : null, c.taken ? TAKEN[c.taken] : 'Not taken'].filter(Boolean).join(' · ')}</p>
          {c.username ? <p className="muted">@{c.username.split(/(?<=[._])/).map((x, n) => <span key={n}>{n ? <wbr /> : null}{x}</span>)}</p> : null}
          {Object.keys(c.details).length ? <p className="muted">{Object.entries(c.details).map(([k, v]) => `${k}: ${v}`).join(' · ')}</p> : null}
        </div>
        {c.urgent ? <p className="message attention"><strong>Someone may be in danger.</strong> They were shown Get help now. If a person is being hurt or threatened, tell the safety team at once.</p> : null}
        {c.mergedInto ? <div className="message attention stack-sm"><p><strong>Joined into another case.</strong> Everything moved there.</p><div><button type="button" className="button secondary" onClick={() => onOpen(c.mergedInto!)}>Open that case</button></div></div> : null}
        {c.state !== 'closed' && !c.mergedInto ? (
          <div className="row">
            {c.taken === 'you' ? <button type="button" className="button secondary" disabled={busy} onClick={() => void step('/release', {}, 'Handed back. Anyone can take it now.')}>Hand back</button>
              : c.taken === 'other' ? <button type="button" className="button secondary" disabled={busy} onClick={() => void step('/take', { over: true }, 'You took this case over. It is noted.')}>Take over</button>
                : <button type="button" className="button secondary" disabled={busy} onClick={() => void step('/take', {}, 'You took this case.')}>Take this case</button>}
          </div>
        ) : null}
        {other ? <p className="message attention">Someone else is answering this case. Take it over only if they can’t carry on: it is noted.</p> : null}
        {c.linked.length ? <div className="row" role="group" aria-label="Cases linked to this one">{c.linked.map((l) => <button key={l.id} type="button" className="button quiet" onClick={() => onOpen(l.id)} aria-label={`${LINKS[l.why]} ${l.number}. Open it`}>{`${LINKS[l.why]} ${l.number} · ${STATES[l.state]}`}</button>)}</div> : null}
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
        {replies?.replies.length && !c.mergedInto ? (
          <div className="field">
            <label htmlFor={`${field}-saved`}>Start from a saved reply</label>
            <select id={`${field}-saved`} value={saved} disabled={other} aria-describedby={`${field}-saved-hint`} onChange={(e) => e.target.value && useReply(e.target.value)}>
              <option value="">Choose a reply</option>
              {replies.replies.some((r) => r.fits) ? <optgroup label="YuhAssist found these for their words">{replies.replies.filter((r) => r.fits).map((r) => <option key={r.id} value={r.id}>{r.question}</option>)}</optgroup> : null}
              <optgroup label="All answers">{replies.replies.filter((r) => !r.fits).map((r) => <option key={r.id} value={r.id}>{r.question}</option>)}</optgroup>
            </select>
            <p id={`${field}-saved-hint`} className="muted">The same words as the Help centre. Read and change it to fit them; nothing is sent until you press Send.</p>
          </div>
        ) : null}
        <div className="field">
          <label htmlFor={`${field}-words`}>Your answer</label>
          <textarea id={`${field}-words`} rows={4} maxLength={S.words.maxChars} value={words} disabled={other || Boolean(c.mergedInto)} aria-describedby={`${field}-hint`} onChange={(e) => {
            setWords(e.target.value);
            if (Date.now() - told.current > 4000) { told.current = Date.now(); void call('POST', `/internal/v1/support/${id}/writing`, { on: true }); }
          }} />
          <p id={`${field}-hint`} className="muted">{c.lang === 'en' ? 'In plain, kind words.' : c.translates ? `Write in English. They read it in ${language(c.lang)}.` : `They write in ${language(c.lang)}. Translation isn’t connected yet, so answer in ${language(c.lang)} if you can.`}</p>
        </div>
        {error ? <p className="message attention" role="alert">{error}</p> : null}
        <div className="row">
          <button type="button" className="button primary" disabled={busy || !words.trim() || other || Boolean(c.mergedInto)} onClick={async () => { if (await step('/messages', { words }, 'Sent.')) { setWords(''); setSaved(''); } }}>Send</button>
          {c.state === 'answered' && !other ? <button type="button" className="button secondary" disabled={busy} onClick={() => void step('/close', {}, 'Closed. They can reopen it for 30 days.')}>Close</button> : null}
        </div>
      </div>
      <section className="card review stack-sm" data-part="card" aria-labelledby={`${field}-notes`}>
        <h3 id={`${field}-notes`}>Notes</h3>
        <p className="muted">Only YuhShi’s staff see notes here. Write them as if they will read them: notes are part of their Download my data.</p>
        {c.notes.length ? <ul className="stack-sm" role="list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>{c.notes.map((n) => <li key={n.id} className="message"><p className="muted">{n.you ? 'You' : 'Another staff member'} · {when(n.at)}</p><p dir="auto" style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{n.words}</p></li>)}</ul> : <p className="muted">No notes yet.</p>}
        <div className="field">
          <label htmlFor={`${field}-note`}>New note</label>
          <textarea id={`${field}-note`} rows={2} maxLength={S.desk.notes.maxChars} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div><button type="button" className="button secondary" disabled={busy || !note.trim()} onClick={async () => { if (await step('/notes', { words: note }, 'Note added.')) setNote(''); }}>Add note</button></div>
      </section>
      {c.joinable.length && !c.mergedInto ? (
        <section className="card review stack-sm" data-part="card" aria-labelledby={`${field}-join`}>
          <h3 id={`${field}-join`}>Join another case into this one</h3>
          <p className="muted">They have other open cases. Joining moves its messages and notes here; they see where it went.</p>
          <div className="field">
            <label htmlFor={`${field}-join-case`}>Their other case</label>
            <select id={`${field}-join-case`} value={join} onChange={(e) => setJoin(e.target.value)}>
              <option value="">Choose a case</option>
              {c.joinable.map((j) => <option key={j.id} value={j.id}>{`${j.number} · ${TOPICS[j.topic] ?? j.topic}`}</option>)}
            </select>
          </div>
          <div><button type="button" className="button secondary" disabled={busy || !join} onClick={async () => { if (await step('/merge', { from: join }, 'Joined into this case.')) setJoin(''); }}>Join into this case</button></div>
        </section>
      ) : null}
    </section>
  );
}
