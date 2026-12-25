'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { safety } from '@yuhshi/registers';
import { call } from '../lib/api';
import { breakable } from './CasesView';

/**
 * The words of people's shops (registers/shops.v1.json): each new or changed one before anyone sees it, and shops people
 * reported. What a shop sells is checked by its own service, not here. Nobody decides about their own shop.
 */
type Words = { name: string; line: string; about: string };
type Item = { code: string; at: string; state: 'waiting' | 'listed' | 'declined'; sentAt: string | null; words: Words; before: Words | null; owner: string | null; country: string | null; onSite: boolean; reports: Array<{ reason: string; note: string | null }>; canAct: boolean };
type Loaded = { items: Item[]; reasons: string[]; steps: Array<{ code: string; did: keyof typeof DID; reason: string | null; by: string | null; at: string }> };
const DID = { approve: 'Words approved', decline: 'Words declined', keep: 'Reported, and fine', 'take-down': 'Words taken down' } as const;
const REASON: Record<string, string> = {
  contact: 'Shares contact details, links or other apps', misleading: 'Isn’t true, or could mislead people', 'not-theirs': 'Uses someone else’s name or brand', unclear: 'We can’t tell what the shop is', unkind: 'Breaks the Community Guidelines',
};
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const place = (c: string) => new Intl.DisplayNames('en', { type: 'region' }).of(c) ?? c;
const Name = ({ name }: { name: string }) => <span dir="ltr" className="break">{breakable(`@${name}`)}</span>;

export function ShopsView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/shops');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1>Shops</h1>
        <p className="muted">The name and words people give their shop, before anyone sees them, and shops people reported. Answer within 24 hours.</p>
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
          {data.items.length ? null : <p className="message good">Nothing needs you.</p>}
          {data.items.map((i) => <ShopCard key={`${i.code}-${i.at}-${i.state}`} item={i} reasons={data.reasons} onChange={setData} announce={announce} />)}
          {data.steps.length ? (
            <details>
              <summary>What happened</summary>
              <ul>
                {data.steps.map((s, n) => (
                  <li key={n}>
                    {DID[s.did]}
                    {s.reason ? `: ${(REASON[s.reason] ?? s.reason).toLowerCase()}` : ''}
                    {s.by ? <>, <Name name={s.by} /></> : null}
                    <span className="muted">{`, ${when(s.at)}, shop ${s.code}`}</span>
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

function ShopCard({ item: i, reasons, onChange, announce }: { item: Item; reasons: string[]; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [reason, setReason] = useState('');
  const [saying, setSaying] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const fresh = i.state === 'waiting';
  const act = async (did: 'approve' | 'decline') => {
    if (did === 'decline' && !reason) return setProblem('Choose the reason. The owner reads it.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/shops/${encodeURIComponent(i.code)}`, { did, at: i.at, ...(did === 'decline' ? { reason } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(did === 'approve' ? (fresh ? 'Approved. People see the words now.' : 'It stays as it is.') : fresh ? 'Declined. The owner gets a notice.' : 'Taken down. The shop carries its owner’s own name.');
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`} dir="auto">
          {i.words.name}
        </h2>
        <p className="muted">
          {fresh ? (i.before ? 'Changed words' : 'New shop') : 'Shown now'}
          {i.owner ? <>, by <Name name={i.owner} /></> : null}
          {i.country ? ` (${place(i.country)})` : ''}
          {i.sentAt ? `, ${when(i.sentAt)}` : ''}
          {i.onSite ? ', on yuhshi.com too' : ''}
        </p>
      </div>
      {i.words.line ? <p dir="auto"><strong>{i.words.line}</strong></p> : null}
      {i.words.about ? <p dir="auto" style={{ whiteSpace: 'pre-line' }}>{i.words.about}</p> : null}
      {i.before ? (
        <details>
          <summary>What people see now</summary>
          <p dir="auto"><strong>{i.before.name}</strong></p>
          {i.before.line ? <p dir="auto">{i.before.line}</p> : null}
          {i.before.about ? <p dir="auto" style={{ whiteSpace: 'pre-line' }}>{i.before.about}</p> : null}
        </details>
      ) : null}
      {i.reports.length ? (
        <div className="message attention">
          <p>{`Reported by ${i.reports.length} ${i.reports.length === 1 ? 'person' : 'people'}:`}</p>
          <ul>
            {i.reports.map((r, n) => (
              <li key={n} dir="auto">
                {safety.reasons.find((x) => x.id === r.reason)?.words.en ?? r.reason}
                {r.note ? `: ${r.note}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!i.canAct ? (
        <p className="muted">This is your own shop, so someone else decides.</p>
      ) : (
        <>
          {saying ? (
            <div className="field">
              <label htmlFor={`${uid}-r`}>Reason (the owner reads this)</label>
              <select id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Choose one</option>
                {[...reasons].sort((a, b) => (REASON[a] ?? a).localeCompare(REASON[b] ?? b)).map((r) => (
                  <option key={r} value={r}>
                    {REASON[r] ?? r}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {problem ? (
            <p className="error" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="row">
            <button type="button" className="button primary" disabled={busy} onClick={() => void act(saying ? 'decline' : 'approve')}>
              {saying ? (fresh ? 'Decline' : 'Take down') : fresh ? 'Approve' : 'It’s fine'}
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => { setSaying(!saying); setProblem(''); }}>
              {saying ? 'Cancel' : fresh ? 'Decline' : 'Take down'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
