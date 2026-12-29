'use client';

import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { RuleSelect } from './RuleCounts';
import { safety } from '@yuhshi/registers';
import { marketCategory, SALE_WAYS, type SaleWay } from '@yuhshi/registers/market';
import { call } from '../lib/api';
import { FileCheckWords, type FileCheck } from './FileCheckWords';
import { Go } from './Go';

/**
 * The YuhMarket desk (session M3). Content staff check every item before anyone sees it and approve sellers in twos;
 * safety staff take items down, pause sellers and decide order problems. Nobody decides on their own item or order, and
 * YuhShi never holds the money: a decision only tells the licensed partner whose it is.
 */
interface MarketFile { id: string; name: string; bytes: number; ext: string; check?: FileCheck; clip: { kind: 'audio' | 'video'; status: string; seconds: number } | null }
interface Waiting {
  id: string; code: string; category: string; title: string; about: string; languages: string[]; prices: { free?: true } & Partial<Record<SaleWay, number>>; sample: string | null;
  culture: 'mine' | 'advisor' | null; whatsNew: string | null; files: MarketFile[]; clip: MarketFile | null; pictures: { id: string; status: string }[];
  by: string | null; country: string | null; own: boolean; cultureRules: boolean; isUpdate: boolean;
}
interface SellerWaiting { userId: string; username: string | null; country: string | null; askedAt: string; identity: boolean; payout: boolean; firstDone: boolean; firstByYou: boolean; own: boolean }
interface Found { id: string; code: string; title: string; category: string; sellerId: string; by: string | null; onSale: boolean; takenDown: boolean; sellerPaused: boolean; reasons: string[] }
interface Problem {
  id: string; number: string; title: string; amount: number; currency: string; at: string; appealNote: string | null; decidedByYou: boolean;
  problem: { kind: string; note: string; at: string; answer: string | null; decision: 'buyer' | 'seller' | null; decisionNote: string | null; appealed: boolean };
}
export type Announce = (words: string) => void;

const WAY: Record<SaleWay, string> = { once: 'Buy once', personal: 'Personal licence', commercial: 'Commercial licence', extended: 'Extended licence', monthly: 'Monthly pack' };
const PROBLEM: Record<string, string> = { 'does-not-open': 'A file doesn’t open', 'not-as-described': 'It isn’t what was described', 'not-delivered': 'The buyer didn’t get it', 'did-not-happen': 'It didn’t happen' };
export const dollars = (cents: number, currency = 'USD') => new Intl.NumberFormat('en-GB', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(cents / 100);
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${Math.round(bytes / 1e6)} MB`);
const nameOf = (id: string) => marketCategory(id).category.label.en;
export const reasonOf = (id: string) => safety.reasons.find((r) => r.id === id)?.words.en ?? id;

/** One list from the server: waiting, failed (with Try again), empty or its cards. */
export function useList<T>(path: string) {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<{ items: T[] }>('GET', path);
    if (r.ok) setItems(r.items);
    else setError(r.message);
  }, [path]);
  useEffect(() => {
    void load();
  }, [load]);
  return { items, error, load };
}

export function List<T>({ label, none, list, children }: { label: string; none: string; list: ReturnType<typeof useList<T>>; children: (item: T) => ReactNode }) {
  const headingId = useId();
  return (
    <section className="stack-sm" aria-labelledby={headingId}>
      <h2 id={headingId}>{label}</h2>
      {list.error ? (
        <div className="message attention" role="alert">
          <p>{list.error}</p>
          <button type="button" className="button secondary" onClick={() => void list.load()}>Try again</button>
        </div>
      ) : list.items === null ? (
        <p role="status" className="muted">Loading</p>
      ) : list.items.length === 0 ? (
        <div className="empty" data-part="card"><p><strong>{none}</strong></p></div>
      ) : (
        <ul className="cards" aria-labelledby={headingId}>{list.items.map(children)}</ul>
      )}
    </section>
  );
}

/** Sends one decision and shows why when it is refused. */
export function useDecision(announce: Announce, done: () => void) {
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const send = async (what: string, path: string, body: unknown, words: string) => {
    setBusy(what);
    setProblem('');
    const r = await call('POST', path, body);
    setBusy('');
    if (!r.ok) return setProblem(r.message);
    announce(words);
    done();
  };
  return { busy, problem, send };
}

export function MarketItemsView({ announce }: { announce: Announce }) {
  const items = useList<Waiting>('/internal/v1/market/listings');
  const sellers = useList<SellerWaiting>('/internal/v1/market/sellers');
  return (
    <div className="stack">
      <div className="intro">
        <h1>YuhMarket</h1>
        <p className="muted">Nobody sees an item until you approve it. Open its files, check they are what the words say, and look for anything the seller may not have the rights to.</p>
      </div>
      <List label="Items waiting" none="No items waiting." list={items}>{(l) => <ItemCard key={l.id} l={l} announce={announce} done={() => void items.load()} />}</List>
      <List label="Sellers waiting" none="No sellers waiting." list={sellers}>{(s) => <SellerCard key={s.userId} s={s} announce={announce} done={() => void sellers.load()} />}</List>
    </div>
  );
}

function ItemCard({ l, announce, done }: { l: Waiting; announce: Announce; done: () => void }) {
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const { busy, problem, send } = useDecision(announce, done);
  const id = useId();
  const base = `/internal/v1/market/listings/${l.id}`;
  const clip = l.clip ?? l.files.find((f) => f.clip) ?? null;
  const advisor = l.cultureRules && l.culture === 'advisor';
  return (
    <li className="card review" data-part="card" data-testid={`market-waiting-${l.id}`}>
      <div className="stack-sm">
        <div className="title">
          <span className="state">{l.isUpdate ? 'Update' : 'New item'}</span>
          <span className="name break">{l.title}</span>
        </div>
        <p className="muted small">{nameOf(l.category)} · {l.by ? <Handle name={l.by} /> : 'No username'}{l.country ? ` · ${l.country}` : ''} · {l.prices.free ? 'Free' : SALE_WAYS.filter((w) => l.prices[w] !== undefined).map((w) => `${WAY[w]} ${dollars(l.prices[w]!)}`).join(', ')}</p>
        <blockquote className="quote"><p className="break">{l.about}</p></blockquote>
        {l.whatsNew ? <p className="small">What changed: {l.whatsNew}</p> : null}
        {l.sample ? <p className="small break">Sample: {l.sample}</p> : null}
        {l.culture ? <p className="small">{l.culture === 'mine' ? 'The seller says they are from this culture.' : 'The seller asked for a cultural advisor.'}</p> : null}
      </div>
      {l.pictures.length || clip?.clip ? (
        <div className="row">
          {l.pictures.map((p, i) => (
            <a key={p.id} href={`${base}/preview/${p.id}`} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${base}/preview/${p.id}`} alt={`Preview ${i + 1} of ${l.pictures.length}`} width={96} height={96} loading="lazy" style={{ objectFit: 'cover' }} />
            </a>
          ))}
          {clip?.clip?.kind === 'audio' ? <audio controls preload="none" src={`${base}/preview/clip_${clip.id}`} aria-label="Preview sound" /> : null}
          {clip?.clip?.kind === 'video' ? <video className="review-video" controls preload="none" src={`${base}/preview/clip_${clip.id}`} aria-label="Preview video" /> : null}
        </div>
      ) : null}
      <ul className="partners" aria-label="Files people get">
        {l.files.map((f) => (
          <li key={f.id}>
            <span className="pname break">{f.name} <span className="muted small">{size(f.bytes)}</span><br /><FileCheckWords check={f.check} /></span>
            {f.check === 'harmful' ? null : <a className="button secondary" href={`${base}/file/${f.id}`} aria-label={`Download ${f.name}`}>Download</a>}
          </li>
        ))}
      </ul>
      {l.own ? (
        <p className="message progress">This is your own item. Someone else must check it.</p>
      ) : (
        <>
          {advisor ? <label className="check"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />A cultural advisor has checked this item</label> : null}
          <div className="field">
            <label htmlFor={id}>Reason the seller reads (needed to decline)</label>
            <textarea id={id} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {problem ? <p className="error" role="alert">{problem}</p> : null}
          <div className="row">
            <Go busy={Boolean(busy)} working={busy === 'yes'} needs={[[!advisor || checked, 'Ask a cultural advisor to check it, then tick the box above.'], [!l.files.some((f) => f.check === 'harmful'), 'A file is harmful, so this can’t be approved. Decline it with a reason.', id]]} onClick={() => void send('yes', base, { approve: true, cultureChecked: checked }, `Approved. “${l.title}” is on YuhMarket.`)}>Approve</Go>
            <Go look="secondary" busy={Boolean(busy)} working={busy === 'no'} needs={[[!!reason.trim(), 'Write the reason first. The person reads it.', id]]} onClick={() => void send('no', base, { approve: false, reason }, 'Declined. The seller reads your reason and can send it again.')}>Decline</Go>
          </div>
        </>
      )}
    </li>
  );
}

function SellerCard({ s, announce, done }: { s: SellerWaiting; announce: Announce; done: () => void }) {
  const { busy, problem, send } = useDecision(announce, done);
  const ready = s.identity && s.payout;
  const words = s.own ? 'This is you. Someone else must approve you.' : !ready ? 'Waiting for the partner’s checks.' : s.firstByYou ? 'You approved. A second staff member must approve too.' : null;
  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title"><span className="name">{s.username ? <Handle name={s.username} /> : 'No username'}</span></div>
        <p className="muted small">{s.country ? `${s.country} · ` : ''}asked {day(s.askedAt)}</p>
        <div className="envs">
          <span className={`state ${s.identity ? 'good' : ''}`}>{s.identity ? 'Identity checked' : 'Identity not checked yet'}</span>
          <span className={`state ${s.payout ? 'good' : ''}`}>{s.payout ? 'Payout ready' : 'Payout not ready yet'}</span>
          <span className={`state ${s.firstDone ? 'good' : ''}`}>{s.firstDone ? '1 of 2 approvals' : '0 of 2 approvals'}</span>
        </div>
      </div>
      {words ? <p className="small">{words}</p> : null}
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      {words ? null : (
        <div className="row">
          <button type="button" className="button primary" disabled={Boolean(busy)} aria-busy={Boolean(busy)} onClick={() => void send('yes', `/internal/v1/market/sellers/${s.userId}/approve`, {}, s.firstDone ? 'Approved. They can sell now.' : 'Your approval is in. One more to go.')}>Approve seller</button>
        </div>
      )}
    </li>
  );
}

export function MarketSafetyView({ announce }: { announce: Announce }) {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const found = useList<Found>(`/internal/v1/market/items${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const problems = useList<Problem>('/internal/v1/market/problems');
  const id = useId();
  return (
    <div className="stack">
      <div className="intro">
        <h1>YuhMarket safety</h1>
        <p className="muted">Take down items that break a rule, pause their seller, and decide order problems. People who already have an item keep it.</p>
      </div>
      <List label="Order problems" none="No order problems waiting." list={problems}>{(o) => <ProblemCard key={o.id} o={o} announce={announce} done={() => void problems.load()} />}</List>
      <form className="row" role="search" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }}>
        <div className="field grow">
          <label htmlFor={id}>Find by item code or @username</label>
          <input id={id} type="search" value={typed} maxLength={80} autoComplete="off" onChange={(e) => { setTyped(e.target.value); if (!e.target.value) setQ(''); }} />
        </div>
        <button type="submit" className="button secondary">Find</button>
      </form>
      <List label={q ? 'Found' : 'Reported items'} none={q ? 'Nothing with that code or username.' : 'No reported items.'} list={found}>{(l) => <FoundCard key={l.id} l={l} announce={announce} done={() => void found.load()} />}</List>
    </div>
  );
}

function FoundCard({ l, announce, done }: { l: Found; announce: Announce; done: () => void }) {
  const [reason, setReason] = useState('');
  const [rule, setRule] = useState('');
  const { busy, problem, send } = useDecision(announce, done);
  const id = useId();
  const pause = `/internal/v1/market/sellers/${l.sellerId}/pause`;
  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title">
          <span className={`state ${l.takenDown ? 'attention' : l.onSale ? 'good' : ''}`}>{l.takenDown ? 'Taken down' : l.onSale ? 'On YuhMarket' : 'Not on YuhMarket'}</span>
          {l.sellerPaused ? <span className="state attention">Seller paused</span> : null}
          <span className="name break">{l.title}</span>
        </div>
        <p className="muted small">{nameOf(l.category)} · {l.by ? <Handle name={l.by} /> : 'No username'} · code {l.code}</p>
        {l.reasons.length ? <p className="small">Reported for: {l.reasons.map(reasonOf).join(', ')}</p> : null}
      </div>
      <div className="field">
        <label htmlFor={id}>Reason the seller reads</label>
        <textarea id={id} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <RuleSelect optional value={rule} onChange={setRule} />
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      <div className="row">
        {l.takenDown ? null : <Go look="danger" busy={Boolean(busy)} working={busy === 'down'} needs={[[!!reason.trim(), 'Write the reason first. The person reads it.', id]]} onClick={() => void send('down', `/internal/v1/market/listings/${l.id}/take-down`, { reason, ...(rule ? { rule } : {}) }, 'Taken down. The seller reads your reason.')}>Take down</Go>}
        {l.sellerPaused ? (
          <button type="button" className="button secondary" disabled={Boolean(busy)} aria-busy={busy === 'on'} onClick={() => void send('on', pause, { on: false }, 'The seller can sell again.')}>Let the seller sell again</button>
        ) : (
          <Go look="secondary" busy={Boolean(busy)} working={busy === 'off'} needs={[[!!reason.trim(), 'Write the reason first. The person reads it.', id]]} onClick={() => void send('off', pause, { reason }, 'Paused. None of their items can be bought until you let them sell again.')}>Pause the seller</Go>
        )}
      </div>
    </li>
  );
}

function ProblemCard({ o, announce, done }: { o: Problem; announce: Announce; done: () => void }) {
  const [note, setNote] = useState('');
  const { busy, problem, send } = useDecision(announce, done);
  const id = useId();
  const decide = (side: 'buyer' | 'seller') => void send(side, `/internal/v1/market/problems/${o.id}`, { side, note }, side === 'buyer' ? 'Decided for the buyer. The partner is told to give the money back.' : 'Decided for the seller. The partner is told to pay them.');
  const mine = o.problem.appealed && o.decidedByYou;
  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title">
          <span className={`state ${o.problem.appealed ? 'attention' : ''}`}>{o.problem.appealed ? 'Appeal' : 'Problem'}</span>
          <span className="name break">{o.title}</span>
        </div>
        <p className="muted small">{o.number} · {dollars(o.amount, o.currency)} · reported {day(o.problem.at)}</p>
        <p>{PROBLEM[o.problem.kind] ?? o.problem.kind}</p>
      </div>
      <blockquote className="quote"><p className="muted small">The buyer</p><p className="break">{o.problem.note}</p></blockquote>
      <blockquote className="quote"><p className="muted small">The seller</p><p className="break">{o.problem.answer ?? 'No answer in time.'}</p></blockquote>
      {o.problem.appealed ? (
        <>
          <p className="small">First decided for the {o.problem.decision}: {o.problem.decisionNote}</p>
          {o.appealNote ? <blockquote className="quote"><p className="muted small">The appeal</p><p className="break">{o.appealNote}</p></blockquote> : null}
        </>
      ) : null}
      {mine ? (
        <p className="message progress">You decided this the first time. A different reviewer must look at the appeal.</p>
      ) : (
        <>
          <div className="field">
            <label htmlFor={id}>Why, in words both sides read</label>
            <textarea id={id} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {problem ? <p className="error" role="alert">{problem}</p> : null}
          <div className="row">
            <Go look="secondary" busy={Boolean(busy)} working={busy === 'buyer'} needs={[[note.trim().length >= 5, 'Write why first, in at least 5 letters. Both people read it.', id]]} onClick={() => decide('buyer')}>Give the money back</Go>
            <Go look="secondary" busy={Boolean(busy)} working={busy === 'seller'} needs={[[note.trim().length >= 5, 'Write why first, in at least 5 letters. Both people read it.', id]]} onClick={() => decide('seller')}>Pay the seller</Go>
          </div>
        </>
      )}
    </li>
  );
}

/** An @username that may break only after its full stops and underscores (rule 13). */
export function Handle({ name }: { name: string }) {
  const bits = `@${name}`.split(/(?<=[._])/);
  return <span>{bits.map((b, i) => <span key={i}>{b}{i < bits.length - 1 ? <wbr /> : null}</span>)}</span>;
}
