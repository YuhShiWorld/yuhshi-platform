'use client';

import { Fragment, useCallback, useEffect, useId, useState } from 'react';
import { formatMoney } from '@yuhshi/registers';
import { call } from '../lib/api';
import { breakable } from './CasesView';
import { CopyIcon } from './CopyIcon';

/**
 * Payments a buyer asked their bank to take back (registers/billing.v1.json claims). A person reads the facts, then sends
 * them to the bank or lets the buyer keep the money. The bank decides. Every step is kept with who, when and why.
 */
type Did = 'answer' | 'accept' | 'won' | 'lost';
type Item = {
  id: string; partner: string; partnerRef: string; buyer: string | null; amountMinor: number | null; currency: string | null; state: 'answer' | 'waiting' | 'look'; reason: keyof typeof REASON; asking: boolean; part: boolean;
  answerBy: string | null; openedAt: string; things: Array<{ title: string; seller: string | null }>; facts: string[]; canAccept: boolean;
};
type Loaded = {
  items: Item[]; ended: Array<{ id: string; how: 'won' | 'lost'; buyer: string | null; amountMinor: number | null; currency: string | null; at: string }>; off: Array<{ id: string; username: string | null }>;
  steps: Array<{ id: string; did: Did | 'open'; by: string | null; note: string; at: string }>;
};
const REASON = {
  fraud: 'The buyer’s bank says the buyer didn’t make this payment.',
  'not-received': 'The buyer says they didn’t receive it.',
  'not-right': 'The buyer says it wasn’t what was promised.',
  twice: 'The buyer says they paid twice.',
  'no-refund': 'The buyer says money they were owed didn’t come back, or that they had stopped it.',
  other: 'The bank gave no clear reason.',
} as const;
const DID: Record<Did | 'open', string> = { answer: 'Answered the bank', accept: 'Let the buyer keep the money', won: 'Marked: the money is back at YuhShi', lost: 'Marked: the buyer keeps the money', open: 'Opened paying again' };
const PARTNER: Record<string, string> = { stripe: 'Stripe', flutterwave: 'Flutterwave', dlocal: 'dLocal', razorpay: 'Razorpay' };
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const sum = (i: { amountMinor: number | null; currency: string | null }) => (i.amountMinor === null || !i.currency ? 'Amount not said' : formatMoney(i.amountMinor, i.currency, 'en'));
const end = (id: string) => id.slice(-8);
const Name = ({ name }: { name: string }) => (
  <span dir="ltr" className="break">
    {breakable(`@${name}`)}
  </span>
);

export function BankClaimsView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/claims');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const waiting = data?.items.filter((i) => i.state === 'waiting') ?? [];
  const mine = data?.items.filter((i) => i.state !== 'waiting') ?? [];
  return (
    <div className="stack">
      <div className="intro">
        <h1>Bank claims</h1>
        <p className="muted">Payments a buyer asked their bank to take back. The bank decides; YuhShi sends it the facts in time.</p>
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
          {mine.length ? mine.map((i) => <ClaimCard key={`${i.id}-${i.state}`} item={i} onChange={setData} announce={announce} />) : <p className="message good">No bank waits for an answer.</p>}
          {waiting.length ? (
            <section className="stack" aria-labelledby="claims-waiting">
              <h2 id="claims-waiting">Waiting for the bank</h2>
              <ul>
                {waiting.map((i) => (
                  <li key={i.id}>
                    <span dir="auto">{i.things.map((t) => t.title).join(', ') || 'A payment YuhShi doesn’t know'}</span>, <strong>{sum(i)}</strong>
                    {i.buyer ? <> from <Name name={i.buyer} /></> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {data.off.map((p) => (
            <OffCard key={p.id} person={p} onChange={setData} announce={announce} />
          ))}
          {data.ended.length || data.steps.length ? (
            <details>
              <summary>What happened</summary>
              <ul>
                {data.ended.map((e) => (
                  <li key={e.id}>
                    {e.how === 'won' ? 'The bank left the money with YuhShi' : 'The bank gave the money back'}: <strong>{sum(e)}</strong>
                    {e.buyer ? <> from <Name name={e.buyer} /></> : null} <span className="muted">{when(e.at)}</span>
                  </li>
                ))}
                {data.steps.map((s, n) => (
                  <li key={`s${n}`}>
                    {DID[s.did]}
                    {s.by ? <span dir="auto">{`, ${s.by}`}</span> : null}
                    <span className="muted">{`, ${when(s.at)}, number ending in ${end(s.id)}`}</span>
                    <p dir="auto">{s.note}</p>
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

/** The words as the bank gets them; a long number may go on to the next line only after every fourth sign, and is copied whole. */
const exact = (fact: string) => fact.split(/([0-9A-Z]{16,})/).map((part, n) => (n % 2 ? <Fragment key={n}>{part.match(/.{1,4}/g)!.map((four, k) => <Fragment key={k}>{four}<wbr /></Fragment>)}</Fragment> : part));

function ClaimCard({ item: i, onChange, announce }: { item: Item; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [note, setNote] = useState('');
  const [more, setMore] = useState('');
  const [sure, setSure] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const partner = PARTNER[i.partner] ?? 'The partner';
  const act = async (did: Did) => {
    if (note.trim().length < 5) return setProblem('Say why. The other staff read this.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/claims/${encodeURIComponent(i.id)}`, { did, note: note.trim(), ...(more.trim() ? { more: more.trim() } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(did === 'answer' ? 'The facts were sent to the bank.' : 'Done.');
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`} dir="auto">
          {i.things.length ? i.things.map((t) => t.title).join(', ') : 'A payment YuhShi doesn’t know'}
        </h2>
        <p>
          <strong>{sum(i)}</strong>
          {i.buyer ? <> from <Name name={i.buyer} /></> : null} <span className="muted">{when(i.openedAt)}</span>
        </p>
        {i.things.some((t) => t.seller) ? (
          <p className="muted">
            Sold by{' '}
            {[...new Set(i.things.flatMap((t) => (t.seller ? [t.seller] : [])))].map((s, n) => (
              <span key={s}>
                {n ? ', ' : ''}
                <Name name={s} />
              </span>
            ))}
          </p>
        ) : null}
      </div>
      <p className="message attention">
        {REASON[i.reason]}
        {i.asking ? ' It only asks for now: no money has been taken.' : ''}
        {i.part ? ' It is about a part of the payment.' : ''}
      </p>
      {i.state === 'look' ? <p>{`${partner} says this is over, but not how. Look in its own dashboard, then say it here.`}</p> : <p>{i.answerBy ? <strong>{`Answer before ${when(i.answerBy)}`}</strong> : `${partner} doesn’t say until when. Answer today.`}</p>}
      <div className="row">
        <span>{`${partner}’s number ends in ${end(i.partnerRef)}`}</span>
        <CopyIcon label={`Copy ${partner}’s number`} value={i.partnerRef.split(':').slice(1).join(':')} onCopied={() => announce('Copied. Search for it in the partner’s own dashboard.')} onCant={() => setProblem(`It couldn’t be copied. It ends in ${end(i.partnerRef)}.`)} />
      </div>
      {i.facts.length ? (
        <div>
          <h3>What the bank will read</h3>
          <ul>
            {i.facts.map((f, n) => (
              <li key={n} dir="auto" className="break">
                {exact(f)}
              </li>
            ))}
          </ul>
          <div className="field">
            <label htmlFor={`${uid}-m`}>Something to add for the bank, in English (you can leave this empty)</label>
            <textarea id={`${uid}-m`} rows={2} maxLength={1000} value={more} onChange={(e) => setMore(e.target.value)} />
            <p className="muted">Facts only. Never messages, calls, health or where someone was.</p>
          </div>
          {i.partner === 'flutterwave' ? <p className="muted">Flutterwave may also ask for a file. Add it in its own dashboard.</p> : null}
        </div>
      ) : null}
      <div className="field">
        <label htmlFor={`${uid}-n`}>What you found and why</label>
        <textarea id={`${uid}-n`} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {sure ? (
        <div className="message attention stack">
          <p>The buyer keeps the money and what they bought ends. This can’t be undone.</p>
          <div className="row">
            <button type="button" className="button primary" disabled={busy} onClick={() => void act(i.state === 'look' ? 'lost' : 'accept')}>
              Yes, let them keep it
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => setSure(false)}>
              Not now
            </button>
          </div>
        </div>
      ) : (
        <div className="row">
          {i.state === 'look' ? (
            <button type="button" className="button primary" disabled={busy} onClick={() => void act('won')}>
              The money is back at YuhShi
            </button>
          ) : i.facts.length ? (
            <button type="button" className="button primary" disabled={busy} onClick={() => void act('answer')}>
              Send this to the bank
            </button>
          ) : null}
          {i.canAccept || i.state === 'look' ? (
            <button type="button" className="button secondary" disabled={busy} onClick={() => setSure(true)}>
              The buyer keeps the money
            </button>
          ) : null}
        </div>
      )}
      {!i.canAccept && i.state === 'answer' ? <p className="muted">{`To let the buyer keep the money, don’t answer: ${partner} then closes it by itself.`}</p> : null}
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  );
}

/** Paying is off for someone whose bank gave several payments back, until a person has looked. */
function OffCard({ person, onChange, announce }: { person: { id: string; username: string | null }; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const open = async () => {
    if (note.trim().length < 5) return setProblem('Say why. The other staff read this.');
    setBusy(true);
    const r = await call<Loaded>('POST', `/internal/v1/claims/people/${encodeURIComponent(person.id)}/open`, { note: note.trim() });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce('Paying is open again for them.');
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`}>Paying is off for {person.username ? <Name name={person.username} /> : 'someone without a username'}</h2>
      <p>Their bank gave back several payments in a year. A stolen card is one reason; look before you open it.</p>
      <div className="field">
        <label htmlFor={`${uid}-n`}>What you found and why</label>
        <textarea id={`${uid}-n`} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="row">
        <button type="button" className="button secondary" disabled={busy} onClick={() => void open()}>
          Open paying again
        </button>
      </div>
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  );
}
