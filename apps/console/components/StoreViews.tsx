'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { RuleSelect } from './RuleCounts';
import { store as S, type AppKind, type AppPrice, type AppUse } from '@yuhshi/registers/store';
import { twoCopies, type Shared, type TogetherWay } from '@yuhshi/registers/together';
import { call } from '../lib/api';
import { dollars, Handle, List, reasonOf, size, useDecision, useList, type Announce } from './MarketViews';
import { FileCheckWords, type FileCheck } from './FileCheckWords';
import { Go } from './Go';

/**
 * The YuhStore desk (session M3; safety assessment S1). Content staff go through every check on every app and every new
 * version before anyone sees it, and choose up to 3 labelled picks; safety staff switch an app off for everyone at once
 * and remove reviews. Nobody decides on their own app.
 */
interface Waiting {
  id: string; code: string; kind: AppKind; category: string; name: string; line: string; about: string; uses: AppUse[]; newUses: AppUse[]; keeps: string; languages: string[]; lite: boolean; offline: string; price: AppPrice;
  address: string | null; returns: string[]; codeBytes: number | null; codeCheck?: FileCheck; icon: { id: string } | null; pictures: { id: string }[]; whatsNew: string | null; dev: string | null; by: string | null; own: boolean; isUpdate: boolean; together?: TogetherWay;
}
interface Found { id: string; code: string; name: string; line: string; kind: AppKind; by: string | null; running: boolean; off: boolean; pick: boolean; own: boolean; reasons: string[] }
interface Review { id: string; stars: number; words: string; name: string; reason: string }

const KIND: Record<AppKind, string> = { 'mini-app': 'Mini app', 'connected-app': 'Connected app', 'business-tool': 'Business tool' };
const USE: Record<AppUse, string> = { name: 'Name and @username', languages: 'Languages', phrases: 'Saved phrases', save: 'A place to keep progress', 'market-sales': 'Their own YuhMarket sales' };
const CHECKS: Record<string, string> = {
  rules: 'It follows every YuhStore rule: nothing hidden, no gambling, no payments outside YuhShi',
  privacy: 'It asks only for what it needs, and its privacy label says what it really keeps',
  accessibility: 'It works with a screen reader, a keyboard and large text',
  works: 'It opens and does what its words say',
  together: 'Tried with two people: both see the same thing, someone who joins late catches up, and it shows no names it wasn’t given',
};
const priceOf = (p: AppPrice) => (p.free || !p.amount ? 'Free' : `${dollars(p.amount)}${p.way === 'monthly' ? ' a month' : ''}${p.trialDays ? `, ${p.trialDays}-day trial` : ''}`);
const base = (id: string) => `/internal/v1/store/apps/${id}`;

export function StoreAppsView({ announce }: { announce: Announce }) {
  const waiting = useList<Waiting>('/internal/v1/store/apps');
  const listed = useList<Found>('/internal/v1/store/find?listed=1');
  return (
    <div className="stack">
      <div className="intro">
        <h1>YuhStore</h1>
        <p className="muted">Nobody sees an app or a new version until you approve it. Try it, read what it asks for, and go through every check.</p>
      </div>
      <List label="Apps waiting" none="No apps waiting." list={waiting}>{(a) => <AppCard key={a.id} a={a} announce={announce} done={() => { void waiting.load(); void listed.load(); }} />}</List>
      <List label="Choose YuhShi picks" none="No apps in YuhStore yet." list={listed}>{(a) => <PickCard key={a.id} a={a} announce={announce} done={() => void listed.load()} />}</List>
    </div>
  );
}

function AppCard({ a, announce, done }: { a: Waiting; announce: Announce; done: () => void }) {
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState<string[]>([]);
  const [trying, setTrying] = useState(false);
  const together = a.together !== undefined && a.together !== 'no';
  const checks = [...S.checks, ...(together ? [S.checkTogether] : [])];
  const { busy, problem, send } = useDecision(announce, done);
  const id = useId();
  const all = checks.every((c) => checked.includes(c));
  return (
    <li className="card review" data-part="card" data-testid={`store-waiting-${a.id}`}>
      <div className="stack-sm">
        <div className="title">
          <span className="state">{a.isUpdate ? 'New version' : 'New app'}</span>
          <span className="name break">{a.name}</span>
        </div>
        <p className="muted small">{KIND[a.kind]} · {a.dev ?? 'No name'} · {a.by ? <Handle name={a.by} /> : 'No username'} · {priceOf(a.price)}</p>
        <p className="break">{a.line}</p>
        <blockquote className="quote"><p className="break">{a.about}</p></blockquote>
        {a.whatsNew ? <p className="small break">What’s new: {a.whatsNew}</p> : null}
        <p className="small">Asks for: {a.uses.length ? a.uses.map((u) => USE[u]).join(', ') : 'nothing'}</p>
        {a.isUpdate && a.newUses.length ? <p className="message attention">New in this version, asked of everyone again: {a.newUses.map((u) => USE[u]).join(', ')}</p> : null}
        <p className="small break">Says it keeps: {a.keeps}</p>
        <p className="small">{a.lite ? 'Works on Lite' : 'Not on Lite'} · {{ yes: 'works offline', partly: 'partly works offline', no: 'needs a connection' }[a.offline]} · {a.languages.join(', ')}</p>
        {together ? <p className="small">Can be shown to everyone in a G-YuhGo: {a.together === 'owners' ? 'only people who have it can join' : 'everyone in the call can join'}</p> : null}
        {a.address ? <p className="small break">Opens at {a.address}</p> : null}
        {a.returns.length ? <p className="small break">Sends people back to {a.returns.join(', ')}</p> : null}
      </div>
      {a.icon || a.pictures.length ? (
        <div className="row">
          {[...(a.icon ? [{ ...a.icon, what: 'Icon' }] : []), ...a.pictures.map((p, i) => ({ ...p, what: `Picture ${i + 1} of ${a.pictures.length}` }))].map((p) => (
            <a key={p.id} href={`${base(a.id)}/picture?pid=${p.id}`} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${base(a.id)}/picture?pid=${p.id}`} alt={p.what} width={96} height={96} loading="lazy" style={{ objectFit: 'cover' }} />
            </a>
          ))}
        </div>
      ) : null}
      {a.kind === 'mini-app' ? (
        <div className="stack-sm">
          <FileCheckWords check={a.codeCheck} />
          {a.codeCheck === 'harmful' ? null : <div className="row">
            <button type="button" className="button secondary" aria-expanded={trying} onClick={() => setTrying(!trying)}>{trying ? 'Close the app' : 'Try the app'}</button>
            <a className="button secondary" href={`${base(a.id)}/code`}>Download its file{a.codeBytes ? `, ${size(a.codeBytes)}` : ''}</a>
          </div>}
          {trying ? together ? <TryTwo id={a.id} name={a.name} /> : <TryApp id={a.id} name={a.name} /> : null}
        </div>
      ) : a.address ? (
        <div className="row"><a className="button secondary" href={a.address} target="_blank" rel="noreferrer noopener">Open its site</a></div>
      ) : null}
      {a.own ? (
        <p className="message progress">This is your own app. Someone else must check it.</p>
      ) : (
        <>
          <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <legend><strong>Checks</strong></legend>
            {checks.map((c) => <label key={c} className="check"><input type="checkbox" checked={checked.includes(c)} onChange={(e) => setChecked((x) => (e.target.checked ? [...x, c] : x.filter((y) => y !== c)))} />{CHECKS[c]}</label>)}
          </fieldset>
          <div className="field">
            <label htmlFor={id}>Reason the developer reads (needed to decline)</label>
            <textarea id={id} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {problem ? <p className="error" role="alert">{problem}</p> : null}
          <div className="row">
            <Go busy={Boolean(busy)} working={busy === 'yes'} needs={[[all, 'Tick each thing you checked first.']]} onClick={() => void send('yes', base(a.id), { approve: true, checks: checked }, `Approved. ${a.name} is in YuhStore.`)}>Approve</Go>
            <Go look="secondary" busy={Boolean(busy)} working={busy === 'no'} needs={[[!!reason.trim(), 'Write the reason first. The person reads it.', id]]} onClick={() => void send('no', base(a.id), { approve: false, reason }, 'Declined. The developer reads your reason and can send it again.')}>Decline</Go>
          </div>
        </>
      )}
    </li>
  );
}

/** The app as two people in a G-YuhGo have it: what one does shows in the other's copy. */
function TryTwo({ id, name }: { id: string; name: string }) {
  const [pair] = useState(twoCopies);
  return (
    <div className="row" style={{ alignItems: 'flex-start' }}>
      {pair.map((shared, i) => (
        <div key={i} className="stack-sm" style={{ flex: '1 1 280px', minWidth: 0 }}>
          <p className="small"><strong>Person {i + 1}</strong></p>
          <TryApp id={id} name={`${name}, person ${i + 1}`} shared={shared} />
        </div>
      ))}
    </div>
  );
}

/** The app in the same sealed frame people get, answered with made-up details, never a member's. */
function TryApp({ id, name, shared = null }: { id: string; name: string; shared?: Shared | null }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const kept = useRef<unknown>(null);
  useEffect(() => {
    let stop: (() => void) | undefined;
    const hear = (e: MessageEvent) => {
      const to = frame.current?.contentWindow;
      const d = e.data as { yuhshi?: number; here?: number; id?: number; use?: string; write?: unknown } | null;
      if (!to || e.source !== to || d?.yuhshi !== 1) return;
      const say = (m: object) => to.postMessage({ yuhshi: 1, ...m }, '*');
      if (d.here) {
        say({ hello: { lang: 'en', dir: 'ltr', dark: matchMedia('(prefers-color-scheme: dark)').matches, lite: false, still: false, largeText: false, together: Boolean(shared) } });
        stop?.();
        stop = shared?.listen((together) => say({ together }));
        return;
      }
      if (typeof d.id !== 'number') return;
      if (d.use === 'together') return say({ id: d.id, ...(shared ? shared.fromApp(d.write) : { ok: false, why: 'not-now' }) });
      if (d.use === 'save') {
        if ('write' in d) kept.current = d.write;
        return say({ id: d.id, ok: true, value: 'write' in d ? true : kept.current });
      }
      const sample = { name: { name: 'Ama', username: 'ama.travels' }, languages: ['en', 'fr'], phrases: [{ words: 'Medaase', language: 'tw', meaning: 'Thank you', meaningLanguage: 'en' }] }[d.use ?? ''];
      say(sample ? { id: d.id, ok: true, value: sample } : { id: d.id, ok: false, why: 'unknown' });
    };
    window.addEventListener('message', hear);
    return () => {
      stop?.();
      window.removeEventListener('message', hear);
    };
  }, [shared]);
  return <iframe ref={frame} src={`${base(id)}/try`} title={`${name}, being tried`} sandbox="allow-scripts" referrerPolicy="no-referrer" allow="" style={{ width: '100%', maxWidth: 420, height: 480, border: '1px solid var(--yh-card-border-color, currentColor)', borderRadius: 12 }} />;
}

function PickCard({ a, announce, done }: { a: Found; announce: Announce; done: () => void }) {
  const { busy, problem, send } = useDecision(announce, done);
  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title">
          {a.pick ? <span className="state good">YuhShi pick</span> : null}
          <span className="name break">{a.name}</span>
        </div>
        <p className="muted small break">{a.line}</p>
      </div>
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      {a.own ? <p className="small">This is your own app, so someone else must choose it.</p> : (
        <div className="row">
          <button type="button" className="button secondary" disabled={Boolean(busy)} aria-busy={Boolean(busy)} aria-label={`${a.pick ? 'Take off the picks' : 'Make a YuhShi pick'}: ${a.name}`} onClick={() => void send('pick', `${base(a.id)}/pick`, { on: !a.pick }, a.pick ? `${a.name} is no longer a pick.` : `${a.name} is a YuhShi pick.`)}>{a.pick ? 'Take off the picks' : 'Make a YuhShi pick'}</button>
        </div>
      )}
    </li>
  );
}

export function StoreSafetyView({ announce }: { announce: Announce }) {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const path = `/internal/v1/store/find${q ? `?q=${encodeURIComponent(q)}` : ''}`;
  const found = useList<Found>(path);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    void call<{ reviews: Review[] }>('GET', '/internal/v1/store/find').then((r) => live && r.ok && setReviews(r.reviews ?? []));
    return () => {
      live = false;
    };
  }, [turn]);
  const id = useId();
  return (
    <div className="stack">
      <div className="intro">
        <h1>YuhStore safety</h1>
        <p className="muted">Switching an app off stops it for everyone at once: nobody can open it, every link to YuhShi ends, everyone who has it reads your reason, and payments still held go back.</p>
      </div>
      <form className="row" role="search" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }}>
        <div className="field grow">
          <label htmlFor={id}>Find by app name, code or @username</label>
          <input id={id} type="search" value={typed} maxLength={80} autoComplete="off" onChange={(e) => { setTyped(e.target.value); if (!e.target.value) setQ(''); }} />
        </div>
        <button type="submit" className="button secondary">Find</button>
      </form>
      <List label={q ? 'Found' : 'Reported apps'} none={q ? 'No app with that name, code or username.' : 'No reported apps.'} list={found}>{(a) => <SafetyCard key={a.id} a={a} announce={announce} done={() => void found.load()} />}</List>
      {reviews.length ? (
        <section className="stack-sm" aria-label="Reported reviews">
          <h2>Reported reviews</h2>
          <ul className="cards">{reviews.map((r) => <ReviewCard key={r.id} r={r} announce={announce} done={() => setTurn((n) => n + 1)} />)}</ul>
        </section>
      ) : null}
    </div>
  );
}

function SafetyCard({ a, announce, done }: { a: Found; announce: Announce; done: () => void }) {
  const [reason, setReason] = useState('');
  const [rule, setRule] = useState('');
  const { busy, problem, send } = useDecision(announce, done);
  const id = useId();
  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title">
          <span className={`state ${a.off ? 'attention' : a.running ? 'good' : ''}`}>{a.off ? 'Switched off' : a.running ? 'In YuhStore' : 'Not in YuhStore'}</span>
          <span className="name break">{a.name}</span>
        </div>
        <p className="muted small">{KIND[a.kind]} · {a.by ? <Handle name={a.by} /> : 'No username'} · code {a.code}</p>
        {a.reasons.length ? <p className="small">Reported for: {a.reasons.map(reasonOf).join(', ')}</p> : null}
      </div>
      {a.off ? <p className="small">It comes back only when its developer sends it again and it passes every check.</p> : a.own ? <p className="message progress">This is your own app. Someone else must decide.</p> : (
        <>
          <div className="field">
            <label htmlFor={id}>Reason everyone who has it reads</label>
            <textarea id={id} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <RuleSelect optional value={rule} onChange={setRule} />
          {problem ? <p className="error" role="alert">{problem}</p> : null}
          <div className="row"><Go look="danger" busy={Boolean(busy)} working={Boolean(busy)} needs={[[!!reason.trim(), 'Write the reason first. The person reads it.', id]]} onClick={() => void send('off', `${base(a.id)}/off`, { reason, ...(rule ? { rule } : {}) }, `${a.name} is off for everyone.`)}>Switch off for everyone</Go></div>
        </>
      )}
    </li>
  );
}

function ReviewCard({ r, announce, done }: { r: Review; announce: Announce; done: () => void }) {
  const { busy, problem, send } = useDecision(announce, done);
  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <p className="muted small">{r.name} · {r.stars} of 5 · reported for: {reasonOf(r.reason)}</p>
        <blockquote className="quote"><p className="break">{r.words || 'No words.'}</p></blockquote>
      </div>
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      <div className="row"><button type="button" className="button danger" disabled={Boolean(busy)} aria-busy={Boolean(busy)} onClick={() => void send('remove', `/internal/v1/store/reviews/${r.id}/remove`, {}, 'The review is removed.')}>Remove review</button></div>
    </li>
  );
}
