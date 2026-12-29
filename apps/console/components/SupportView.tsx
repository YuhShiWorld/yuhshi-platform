'use client';

import { hurts, kindCheck, kindRule, kindWords, worstOf } from '@yuhshi/registers/kind-words';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { support as S } from '@yuhshi/registers/support';
import { call } from '../lib/api';
import { AboutSelects, aboutName, keyName, Resort, RoutesCard, useRoutes, type Names } from './SupportRouting';
import { AssistSays, LivePanel, lineWords, PassOn, useLiveDesk, type About, type Helper, type Line } from './SupportLive';
import { Go } from './Go';

/**
 * YuhSupport's desk (registers/support.v1.json; build session M1): the people waiting, the most urgent first, one
 * conversation at a time, and live chats that ring for whoever is here (SupportLive.tsx). Every opening is logged.
 */
const KW = kindWords.support;
type State = 'open' | 'answered' | 'closed';
/** The three states in their order (steps), then the cases taken by you and those rated low to look at again. */
type View = State | 'mine' | 'low';
type Taken = 'you' | 'other' | null;
type Listed = { id: string; number: string; topic: string; service?: string | null; area?: string | null; fast?: boolean; country?: string | null; lang: string; urgent: boolean; signedIn: boolean; state: State; at: string; taken: Taken; stars: number | null };
type Desk = { here: boolean; totals: Partial<Record<State | 'mine', number>>; rating: { cases: number; mean: number } | null; cases: Listed[] };
type Group = Array<{ id: string; n: number }>;
type Totals = { days: number; waiting: number; urgent: number; untaken: number; oldestMinutes: number | null; firstAnswerMinutes: number | null; opened: number; solvedByAssist: number; byTopic: Group; byService?: Group; byArea?: Group; byLang: Group; byCountry: Group };
type Note = { id: string; you: boolean; words: string; at: string };
type Linked = { id: string; number: string; state: State; why: 'follows' | 'followed' | 'joined' };
type Reply = { id: string; fits: boolean; question: string; words: string; theirs: string | null };
type Msg = { id: string; staff: boolean; you: boolean; by?: string | null; words: string; translated: string | null; photo: string | null; at: string; sign?: 'sent' | 'received' | 'read' };
type Open = { id: string; hurt?: number; live?: { state: string }; number: string; topic: string; service?: string | null; area?: string | null; item?: { kind: string; title: string; number: string | null; state: string; at: string } | null; fast?: boolean; lang: string; urgent: boolean; state: State; stars: number | null; details: Record<string, string>; username: string | null; signedIn: boolean; writing: boolean; translates: boolean; cart: boolean; taken: Taken; with?: boolean; helper?: string | null; events?: Line[]; assist?: (About & { team: string | null }) | null; tried?: About[]; mergedInto: string | null; solvedBy: string | null; notes: Note[]; linked: Linked[]; joinable: Array<{ id: string; number: string; topic: string; service?: string | null; area?: string | null }>; messages: Msg[] };
const STATES: Record<State, string> = { open: 'Waiting', answered: 'Answered', closed: 'Closed' };
const VIEWS: Record<View, string> = { ...STATES, mine: 'Taken by you', low: 'Rated low' };
const TAKEN = { you: 'Taken by you', other: 'Taken by someone else' };
const LINKS = { follows: 'Follows', followed: 'Followed by', joined: 'Joined into this' };
const minutes = (m: number) => (m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`);
const country = (code: string) => new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code;
const TOPICS: Record<string, string> = { accessibility: 'Accessibility', account: 'Account and signing in', calls: 'Calls and lives', cart: 'YuhCart', learning: 'Lessons and learning', market: 'YuhMarket', payments: 'Plans and payments', privacy: 'Privacy and their data', videos: 'Videos and YuhYarns', other: 'Something else' };
/** The person's own thing they added. */
const ITEMS: Record<string, string> = { order: 'Their order', payment: 'Their payment', event: 'Their YuhEvent', session: 'Their YuhExplore' };
const SIGNS = { sent: 'Sent', received: 'Received', read: 'Read' };
const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const language = (code: string) => new Intl.DisplayNames('en', { type: 'language' }).of(code) ?? code;

export function SupportView({ announce }: { announce: (words: string) => void }) {
  const [state, setState] = useState<View>('open');
  const [desk, setDesk] = useState<Desk | null>(null);
  const { desk: live, again } = useLiveDesk();
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const { data: routes, again: routesAgain } = useRoutes();
  const names = routes?.names ?? null;
  const [only, setOnly] = useState({ service: '', area: '', lang: '', country: '' });
  /** The languages and countries in this view, to filter by. */
  const [seen, setSeen] = useState<{ langs: string[]; countries: string[] }>({ langs: [], countries: [] });
  const filter = Object.entries(only).filter(([, v]) => v).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
  const load = useCallback(async () => {
    const r = await call<Desk>('GET', `/internal/v1/support?${state === 'mine' || state === 'low' ? 'view' : 'state'}=${state}${filter}`);
    if (r.ok) {
      setDesk(r);
      if (!filter) setSeen({ langs: [...new Set(r.cases.map((c) => c.lang))].sort((a, b) => language(a).localeCompare(language(b))), countries: [...new Set(r.cases.flatMap((c) => c.country ?? []))].sort((a, b) => country(a).localeCompare(country(b))) });
    }
    setError(r.ok ? '' : r.message);
  }, [state, filter]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">YuhSupport</h1>
        <p className="muted">People who wrote to YuhShi. They see your first name or work name with the YuhShi emblem, never your surname or picture. Opening a case is logged. Never ask for a password, a code or a card number.</p>
      </div>
      {live ? <LivePanel desk={live} again={again} announce={announce} topics={TOPICS} names={names} brief={openId !== null} onOpen={setOpenId} /> : null}
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : null}
      {openId ? <CaseCard key={openId} id={openId} names={names} helpers={live?.helpers ?? []} lead={live?.me.lead ?? false} announce={announce} onOpen={setOpenId} onBack={() => { setOpenId(null); void load(); }} /> : (
        <>
        <TotalsCard names={names} />
        {routes?.lead ? <RoutesCard data={routes} again={routesAgain} announce={announce} /> : null}
        <section className="stack-sm" aria-labelledby="support-list">
          <h2 id="support-list">Conversations</h2>
          <div className="row" role="group" aria-label="Which conversations">
            {(Object.keys(VIEWS) as View[]).map((s) => <button key={s} type="button" className={`button ${s === state ? 'primary' : 'secondary'}`} aria-pressed={s === state} onClick={() => { setDesk(null); setOnly({ service: '', area: '', lang: '', country: '' }); setState(s); }}>{VIEWS[s]}{s !== 'low' && desk?.totals[s] ? ` (${desk.totals[s]})` : ''}</button>)}
          </div>
          {names ? (
            <details>
              <summary style={{ marginBottom: 'var(--yh-space-sm)' }}>{filter ? 'Filtered' : 'Filter by service, language or country'}</summary>
              <div className="stack-sm">
                <AboutSelects names={names} all value={only} onChange={(v) => setOnly((o) => ({ ...o, ...v }))} />
                <div className="field">
                  <label htmlFor="support-lang">Language</label>
                  <select id="support-lang" value={only.lang} onChange={(e) => setOnly((o) => ({ ...o, lang: e.target.value }))}><option value="">All languages</option>{seen.langs.map((l) => <option key={l} value={l}>{language(l)}</option>)}</select>
                </div>
                <div className="field">
                  <label htmlFor="support-country">Country</label>
                  <select id="support-country" value={only.country} onChange={(e) => setOnly((o) => ({ ...o, country: e.target.value }))}><option value="">All countries</option>{seen.countries.map((c) => <option key={c} value={c}>{country(c)}</option>)}</select>
                </div>
                {filter ? <div><button type="button" className="button secondary" onClick={() => setOnly({ service: '', area: '', lang: '', country: '' })}>Show all</button></div> : null}
              </div>
            </details>
          ) : null}
          {desk?.rating ? <p className="muted">Rated {desk.rating.mean.toFixed(1)} of 5, from {desk.rating.cases} cases.</p> : null}
          {!desk ? (error ? null : <p role="status" className="muted">Loading</p>) : desk.cases.length ? (
            <ul className="cards">
              {desk.cases.map((c) => (
                <li key={c.id} className="card review stack-sm" data-part="card">
                  <p><strong>{aboutName(names, TOPICS, c)}</strong></p>
                  {c.urgent ? <p><span className="state attention">Someone may be in danger</span></p> : null}
                  {c.fast && !c.urgent && c.state === 'open' ? <p><span className="state">Before ordinary ones</span></p> : null}
                  <p className="muted">{[c.number, state === 'mine' || state === 'low' ? STATES[c.state] : null, language(c.lang), c.country ? country(c.country) : null, when(c.at), c.signedIn ? null : 'not signed in', c.taken ? TAKEN[c.taken] : null, c.stars ? `rated ${c.stars} of 5` : null].filter(Boolean).join(' · ')}</p>
                  <div><button type="button" className="button secondary" onClick={() => setOpenId(c.id)} aria-label={`Open ${c.number}`}>Open</button></div>
                </li>
              ))}
            </ul>
          ) : <div className="empty" data-part="card"><p><strong>{filter ? 'Nothing here with this filter.' : state === 'open' ? 'Nobody is waiting.' : state === 'mine' ? 'You haven’t taken any case.' : state === 'low' ? 'No low ratings.' : 'Nothing here.'}</strong></p></div>}
        </section>
        </>
      )}
    </div>
  );
}

/** How the desk is doing (registers/support.v1.json desk.totals): never per staff member, small groups as Other. */
function TotalsCard({ names }: { names: Names | null }) {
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
      {t.waiting ? <p className="muted">{t.byService && names ? list(t.byService, (id) => names.services[id] ?? id) : list(t.byTopic, (id) => TOPICS[id] ?? id)}</p> : null}
      {t.waiting && names && t.byArea?.some((a) => a.id !== 'other') ? <p className="muted">Most asked: {list(t.byArea.filter((a) => a.id !== 'other').slice(0, 5), (id) => keyName(names, TOPICS, id))}</p> : null}
      {t.waiting ? <p className="muted">{list(t.byLang, language)}</p> : null}
      {t.byCountry.length && t.waiting ? <p className="muted">{list(t.byCountry, country)}</p> : null}
      <p className="muted">Last {t.days} days: {t.opened} cases{t.firstAnswerMinutes !== null ? `, first answer usually within ${minutes(t.firstAnswerMinutes)}` : ''}, {t.solvedByAssist} solved by YuhAssist’s answer. Only for us: people are never promised a time.</p>
    </section>
  );
}

/** What was written. Hurtful words to a helper stand covered under their rule until the helper opens them (Kind Words). */
function Said({ m }: { m: { staff: boolean; words: string; translated: string | null } }) {
  const [open, setOpen] = useState(false);
  const f = m.staff ? null : worstOf(kindCheck(m.words));
  if (!m.words) return null;
  if (hurts(f) && !open)
    return (
      <div className="row">
        <p><strong>May break a rule: {kindRule(f.rule).words.en}</strong></p>
        <button type="button" className="button quiet" onClick={() => setOpen(true)}>Show the words</button>
      </div>
    );
  return (
    <>
      <p dir="auto" style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{!m.staff && m.translated ? m.translated : m.words}</p>
      {!m.staff && m.translated ? <p className="muted" dir="auto">Their own words: {m.words}</p> : null}
    </>
  );
}

function CaseCard({ id, names, helpers, lead, announce, onBack, onOpen }: { id: string; names: Names | null; helpers: Helper[]; lead: boolean; announce: (words: string) => void; onBack: () => void; onOpen: (id: string) => void }) {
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
  // A specialist who joined answers beside the first helper.
  const other = c?.taken === 'other' && !c.with;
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
          <h2 id={`${field}-title`}>{aboutName(names, TOPICS, c)}</h2>
          <p className="muted">{[c.number, STATES[c.state], language(c.lang), c.stars ? `rated ${c.stars} of 5` : null, c.solvedBy === 'assist' ? 'solved by YuhAssist’s answer' : null, c.taken ? (c.taken === 'other' && c.helper ? `${c.helper} has it` : TAKEN[c.taken]) : 'Not taken'].filter(Boolean).join(' · ')}</p>
          {c.item ? <p className="message" dir="auto"><strong>{ITEMS[c.item.kind] ?? 'Theirs'}:</strong> {[c.item.title, c.item.number, c.item.state.replace(/-/g, ' '), when(c.item.at)].filter(Boolean).join(' · ')}</p> : null}
          {c.username ? <p className="muted">@{c.username.split(/(?<=[._])/).map((x, n) => <span key={n}>{n ? <wbr /> : null}{x}</span>)}</p> : null}
          {Object.keys(c.details).length ? <p className="muted">{Object.entries(c.details).map(([k, v]) => (k === 'country' ? country(v) : k === 'language' ? `reads ${language(v)}` : v)).join(' · ')}</p> : null}
        </div>
        {c.urgent ? <p className="message attention"><strong>Someone may be in danger.</strong> They were shown Get help now. If a person is being hurt or threatened, tell the safety team at once.</p> : null}
        {c.mergedInto ? <div className="message attention stack-sm"><p><strong>Joined into another case.</strong> Everything moved there.</p><div><button type="button" className="button secondary" onClick={() => onOpen(c.mergedInto!)}>Open that case</button></div></div> : null}
        {c.state !== 'closed' && !c.mergedInto ? (
          <div className="row">
            {c.taken === 'you' ? <button type="button" className="button secondary" disabled={busy} onClick={() => void step('/release', {}, 'Handed back. Anyone can take it now.')}>Hand back</button>
              : c.with ? null : c.taken === 'other' ? <button type="button" className="button secondary" disabled={busy} onClick={() => void step('/take', { over: true }, 'You took this case over. It is noted.')}>Take over</button>
                : <button type="button" className="button secondary" disabled={busy} onClick={() => void step('/take', {}, 'You took this case.')}>Take this case</button>}
          </div>
        ) : null}
        {names && c.state !== 'closed' && !c.mergedInto ? <Resort names={names} now={c} inChat={Boolean(c.taken)} step={step} /> : null}
        {c.state !== 'closed' && !c.mergedInto && (c.taken === 'you' || c.with || lead) ? <PassOn id={c.id} helpers={helpers} guess={c.assist?.team ?? null} inChat={c.taken === 'you' || Boolean(c.with)} step={step} /> : null}
        {(c.hurt ?? 0) > 0 && c.state !== 'closed' && (c.taken === 'you' || c.with) && c.live?.state === 'on' ? (
          <div className="message attention stack-sm" data-testid="support-hurt">
            <p><strong>Hurtful words.</strong> They were asked to say it another way. {c.urgent ? 'Someone may be in danger, so this chat stays open: ask the safety team to join.' : (c.hurt ?? 0) >= KW.endFrom ? 'You can end the live chat. Their conversation stays open and is answered in writing; live help is back after a day.' : 'If it goes on, you can end the live chat.'}</p>
            {!c.urgent && (c.hurt ?? 0) >= KW.endFrom ? <div><button type="button" className="button secondary" disabled={busy} onClick={() => void step('/unkind', {}, 'The live chat has ended. The conversation stays open for an answer in writing.')}>End the live chat</button></div> : null}
          </div>
        ) : null}
        <AssistSays assist={c.assist ?? null} tried={c.tried ?? []} />
        {other ? <p className="message attention">{c.helper ?? 'Someone else'} is answering this case. Take it over only if they can’t carry on: it is noted.</p> : null}
        {c.linked.length ? <div className="row" role="group" aria-label="Cases linked to this one">{c.linked.map((l) => <button key={l.id} type="button" className="button quiet" onClick={() => onOpen(l.id)} aria-label={`${LINKS[l.why]} ${l.number}. Open it`}>{`${LINKS[l.why]} ${l.number} · ${STATES[l.state]}`}</button>)}</div> : null}
        {c.signedIn ? null : <p className="message attention"><strong>Not signed in.</strong> Nobody has checked who this is. Never change an account, or say whether one exists, on their word.</p>}
        <ul className="stack-sm" role="list" style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label="Messages">
          {[...c.messages.map((m) => ({ at: m.at, m, e: null })), ...(c.events ?? []).map((e) => ({ at: e.at, m: null, e }))].sort((x, y) => x.at.localeCompare(y.at)).map(({ m, e }) => e ? (
            <li key={e.id} className="muted" style={{ textAlign: 'center' }}>{lineWords(e, names, TOPICS)} · {when(e.at)}</li>
          ) : (
            <li key={m.id} className={`message${m.staff ? ' good' : ''}`}>
              <p className="muted">{m.staff ? (m.you ? 'You' : m.by ?? 'Another staff member') : 'They wrote'} · {when(m.at)}{m.sign ? ` · ${SIGNS[m.sign]}` : ''}</p>
              <Said m={m} />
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
          <Go busy={busy} needs={[[!c.mergedInto, 'This case was joined into another one. Answer there.'], [!other, 'Someone else has this case. Take it over first.'], [other || !!c.mergedInto || !!words.trim(), 'Write your answer first.', `${field}-words`]]} onClick={async () => { if (await step('/messages', { words }, 'Sent.')) { setWords(''); setSaved(''); } }}>Send</Go>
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
        <div><Go look="secondary" busy={busy} needs={[[!!note.trim(), 'Write the note first.', `${field}-note`]]} onClick={async () => { if (await step('/notes', { words: note }, 'Note added.')) setNote(''); }}>Add note</Go></div>
      </section>
      {c.joinable.length && !c.mergedInto ? (
        <section className="card review stack-sm" data-part="card" aria-labelledby={`${field}-join`}>
          <h3 id={`${field}-join`}>Join another case into this one</h3>
          <p className="muted">They have other open cases. Joining moves its messages and notes here; they see where it went.</p>
          <div className="field">
            <label htmlFor={`${field}-join-case`}>Their other case</label>
            <select id={`${field}-join-case`} value={join} onChange={(e) => setJoin(e.target.value)}>
              <option value="">Choose a case</option>
              {c.joinable.map((j) => <option key={j.id} value={j.id}>{`${j.number} · ${aboutName(names, TOPICS, j)}`}</option>)}
            </select>
          </div>
          <div><Go look="secondary" busy={busy} needs={[[!!join, 'Choose the other case first.', `${field}-join-case`]]} onClick={async () => { if (await step('/merge', { from: join }, 'Joined into this case.')) setJoin(''); }}>Join into this case</Go></div>
        </section>
      ) : null}
    </section>
  );
}
