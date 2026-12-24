'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { formatMoney } from '@yuhshi/registers';
import { call } from '../lib/api';
import { breakable } from './CasesView';

/**
 * Money going out that a person has to look at (registers/billing.v1.json payouts): let it go, or stop it and it is
 * ready again for its owner. Nobody can change an amount or where it goes, or see an account number, here.
 */
type Item = {
  id: string; person: string | null; realName: string | null; nameChecked: boolean; country: string; partner: string; usdMinor: number; pointsMinor: number; sendMinor: number; sendCurrency: string; place: string | null; last4: string | null;
  at: string; detailsAt: string | null; why: 'first' | 'large' | 'funds' | 'refused' | 'keys' | 'slow'; partnerRef: string | null; sales: number; buyers: number; gifts?: number; givers?: number; giftsMinor?: number; firstSale: string | null; canAct: boolean;
};
type Loaded = { items: Item[]; steps: Array<{ id: string; did: 'send' | 'stop'; by: string | null; note: string; at: string }> };
const WHY = {
  first: 'The first payout to these details. Look at how the money was earned: one buyer, a new account and quick sales can mean a stolen card.',
  large: 'A large payout. Look at how the money was earned.',
  funds: 'There is too little money in the partner’s account. It was tried several times. Add money there, then let it go again.',
  refused: 'The partner refused it before it began. Look in the partner’s own dashboard: it can be a setting of ours, or the person’s details.',
  keys: 'The partner refused our keys. Put new ones in on Partners; it then goes by itself.',
  slow: 'The partner hasn’t finished this after several days. Look in the partner’s own dashboard. YuhShi keeps asking by itself.',
} as const;
const DID = { send: 'Let go', stop: 'Stopped' } as const;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'medium' });
const end = (id: string) => id.slice(-8);
const PARTNER: Record<string, string> = { stripe: 'Stripe', flutterwave: 'Flutterwave' };
const place = (country: string) => new Intl.DisplayNames('en', { type: 'region' }).of(country) ?? country;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function PayoutsView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/payouts');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1>Payouts</h1>
        <p className="muted">Money going to people that needs a look first. All others go by themselves.</p>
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
          {data.items.length ? data.items.map((i) => <PayoutCard key={i.id} item={i} onChange={setData} announce={announce} />) : <p className="message good">Nothing needs you. All money is on its way or has arrived.</p>}
          {data.steps.length ? (
            <details>
              <summary>What happened</summary>
              <ul>
                {data.steps.map((s, n) => (
                  <li key={n}>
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

function PayoutCard({ item: i, onChange, announce }: { item: Item; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (did: 'send' | 'stop') => {
    if (note.trim().length < 5) return setProblem('Say what you found and why. The other staff read this.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/payouts/${encodeURIComponent(i.id)}`, { did, note: note.trim() });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(did === 'send' ? 'Let go. The partner was asked to send it.' : 'Stopped. The money is ready again for its owner.');
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`}>{formatMoney(i.sendMinor, i.sendCurrency, 'en')}</h2>
        <p>
          {i.realName ? <>To <strong dir="auto">{i.realName}</strong></> : null}
          {i.person ? <>, <span dir="ltr" className="break">{breakable(`@${i.person}`)}</span></> : null}
          {`, ${place(i.country)}`} <span className="muted">{when(i.at)}</span>
        </p>
        <p className="muted">{`${i.place && i.last4 ? `${i.place}, ending in ${i.last4}` : 'Their account'}, with ${PARTNER[i.partner] ?? 'the partner'}. ${i.nameChecked ? 'The bank says it is in their name.' : 'The partner can’t say whose account it is.'}`}</p>
        <p className="muted">
          {i.sales ? `From ${count(i.sales, 'sale', 'sales')} to ${count(i.buyers, 'buyer', 'buyers')}${i.firstSale ? `, the first on ${day(i.firstSale)}` : ''}.` : ''}
          {i.gifts ? ` ${formatMoney(i.giftsMinor ?? 0, 'USD', 'en')} of it from ${count(i.gifts, 'gift', 'gifts')} by ${count(i.givers ?? 0, 'person', 'people')}.` : ''}
          {i.pointsMinor ? ` ${formatMoney(i.pointsMinor, 'USD', 'en')} of it is YuhPoints cashed out.` : ''}
          {` YuhShi’s number ends in ${end(i.id)}.`}
        </p>
      </div>
      <p className="message attention">{WHY[i.why]}</p>
      {i.canAct ? (
        <>
          <div className="field">
            <label htmlFor={`${uid}-n`}>What you found and why</label>
            <textarea id={`${uid}-n`} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="row">
            <button type="button" className="button primary" disabled={busy} onClick={() => void act('send')}>
              Let it go
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => void act('stop')}>
              Stop it
            </button>
          </div>
        </>
      ) : null}
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  );
}
