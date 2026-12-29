'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { formatMoney } from '@yuhshi/registers';
import { call } from '../lib/api';
import { breakable } from './CasesView';
import { CopyIcon } from './CopyIcon';

/**
 * Payments a person has to look at (registers/billing.v1.json orders, refunds): give the money back, or say it already is
 * back. Nobody can charge anyone or change an amount here. Every step is kept with who, when and why.
 */
type Item = { id: string; title: string | null; things: number; buyer: string | null; amountMinor: number; currency: string; partnerRef: string | null; at: string; why: 'given' | 'back' | 'slow' | 'several'; canGiveBack: boolean };
type Loaded = { items: Item[]; steps: Array<{ id: string; did: 'back' | 'settled'; by: string | null; note: string; at: string }> };
const WHY = {
  given: 'Money arrived, but not the amount or currency that was asked for, or what was bought can’t be given as it stands. Nothing more was given.',
  back: 'Giving the money back didn’t work, or the partner never answered. It may already be done, so look in the partner’s own dashboard first.',
  slow: 'The partner has been giving this back for more than a day.',
  several: 'A payment for several things didn’t end as it should. Look in the partner’s own dashboard to see what was taken.',
} as const;
const DID = { back: 'Given back', settled: 'Closed: the money is back' } as const;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
/** The end of a long number, enough to recognise it by. */
const end = (id: string) => id.slice(-8);
const PARTNER: Record<string, string> = { stripe: 'Stripe', flutterwave: 'Flutterwave', dlocal: 'dLocal', razorpay: 'Razorpay' };

export function PaymentsView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/payments');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1>Payments</h1>
        <p className="muted">Payments that need a person. All others look after themselves.</p>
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
          {data.items.length ? data.items.map((i) => <PaymentCard key={i.id} item={i} onChange={setData} announce={announce} />) : <p className="message good">Nothing needs you. Every payment is where it should be.</p>}
          {data.steps.length ? (
            <details>
              <summary>What happened</summary>
              <ul>
                {data.steps.map((s, n) => (
                  <li key={n}>
                    {DID[s.did]}
                    {s.by ? <span dir="auto">{`, ${s.by}`}</span> : null}
                    <span className="muted">{`, ${when(s.at)}`}</span>
                    <span className="muted">{`, number ending in ${end(s.id)}`}</span>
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

function PaymentCard({ item: i, onChange, announce }: { item: Item; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (did: 'back' | 'settled') => {
    if (note.trim().length < 5) return setProblem('Say what you found and why. The other staff read this.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/payments/${encodeURIComponent(i.id)}`, { did, note: note.trim() });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(did === 'back' ? 'The partner was asked to give the money back.' : 'Closed.');
  };
  const [partner, ...ref] = (i.partnerRef ?? '').split(':');
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`} dir="auto">
          {i.title ?? `${i.things} things, paid together`}
        </h2>
        <p>
          <strong>{formatMoney(i.amountMinor, i.currency, 'en')}</strong>
          {i.buyer ? <> from <span dir="ltr" className="break">{breakable(`@${i.buyer}`)}</span></> : null} <span className="muted">{when(i.at)}</span>
        </p>
        <p className="muted">{`YuhShi’s number ends in ${end(i.id)}`}</p>
      </div>
      {i.partnerRef ? (
        <div className="row">
          <span>{`${PARTNER[partner!] ?? 'The partner'}’s number ends in ${end(i.partnerRef)}`}</span>
          <CopyIcon label={`Copy ${PARTNER[partner!] ?? 'the partner'}’s number`} value={ref.join(':') || i.partnerRef!} onCopied={() => announce('Copied. Search for it in the partner’s own dashboard.')} onCant={() => setProblem(`It couldn’t be copied. It ends in ${end(i.partnerRef!)}.`)} />
        </div>
      ) : null}
      <p className="message attention">{WHY[i.why]}</p>
      <div className="field">
        <label htmlFor={`${uid}-n`}>What you found and why</label>
        <textarea id={`${uid}-n`} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="row">
        {i.canGiveBack ? (
          <button type="button" className="button primary" disabled={busy} onClick={() => void act('back')}>
            Give the money back
          </button>
        ) : null}
        <button type="button" className="button secondary" disabled={busy} onClick={() => void act('settled')}>
          It is already back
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
