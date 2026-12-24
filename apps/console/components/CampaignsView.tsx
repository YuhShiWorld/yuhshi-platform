'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { safety } from '@yuhshi/registers';
import { call } from '../lib/api';
import { breakable } from './CasesView';

/**
 * YuhCampaign for staff (registers/campaign.v1.json): every brief before creators see it, and open briefs people
 * reported. A person approves or declines with a reason the business reads; nobody decides about a business they are in.
 */
type Item = {
  id: string; business: string; maker: string | null; state: 'team' | 'open'; title: string; brief: string; lang: string; category: string; postKind: string; postCount: number; postDays: number; changes: number; countries: string[]; languages: string[]; payCents: number; places: number; applyBy: string; sentAt: string | null;
  flags: string[]; reports: Array<{ reason: string; note: string | null }>; canAct: boolean;
};
type Loaded = { items: Item[]; reasons: string[]; steps: Array<{ id: string; did: 'approve' | 'decline' | 'stop'; reason: string | null; note: string | null; by: string | null; at: string }> };
const POST: Record<string, string> = { glints: 'YuhGlint', yarns: 'YuhYarn', sagas: 'YuhSaga' };
const FLAG: Record<string, string> = { scams: 'words often used in scams', notAllowed: 'something YuhShi may not allow', likes: 'pay for likes, views, reviews or followers' };
const REASON: Record<string, string> = { misleading: 'Not clear or not true', notAllowed: 'A subject YuhShi doesn’t allow', likes: 'Pays for likes, views, reviews or followers', unclear: 'It isn’t clear what to make', words: 'Breaks Kind Words', pay: 'The pay doesn’t fit what is asked' };
const usd = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const DID = { approve: 'Approved', decline: 'Declined', stop: 'Stopped' } as const;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const place = (c: string) => new Intl.DisplayNames('en', { type: 'region' }).of(c) ?? c;
const language = (l: string) => new Intl.DisplayNames('en', { type: 'language' }).of(l) ?? l;

export function CampaignsView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/campaigns');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1>YuhCampaign</h1>
        <p className="muted">New briefs from businesses, and open briefs people reported. Answer within 24 hours.</p>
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
          {data.items.length ? data.items.map((i) => <BriefCard key={i.id} item={i} reasons={data.reasons} onChange={setData} announce={announce} />) : <p className="message good">Nothing needs you.</p>}
          {data.steps.length ? (
            <details>
              <summary>What happened</summary>
              <ul>
                {data.steps.map((s, n) => (
                  <li key={n}>
                    {DID[s.did]}
                    {s.reason ? `: ${(REASON[s.reason] ?? s.reason).toLowerCase()}` : ''}
                    {s.by ? <span dir="auto">{`, ${s.by}`}</span> : null}
                    <span className="muted">{`, ${when(s.at)}, number ending in ${s.id.slice(-8)}`}</span>
                    {s.note ? <p dir="auto">{s.note}</p> : null}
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

function BriefCard({ item: i, reasons, onChange, announce }: { item: Item; reasons: string[]; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [declining, setDeclining] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const running = i.state === 'open';
  const act = async (did: 'approve' | 'decline') => {
    if (did === 'decline' && !reason) return setProblem('Choose the reason. The business reads it.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/campaigns/${encodeURIComponent(i.id)}`, { did, ...(did === 'decline' ? { reason, note: note.trim() } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(did === 'approve' ? 'Approved. Creators can see it now.' : 'Declined. The business gets a notice.');
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`} dir="auto">
          {i.title}
        </h2>
        <p className="muted">
          {`In ${language(i.lang)}, for `}
          <strong dir="auto">{i.business}</strong>
          {i.maker ? <>, by <span dir="ltr" className="break">{breakable(`@${i.maker}`)}</span></> : null}
          {i.sentAt ? `, ${when(i.sentAt)}` : ''}
        </p>
      </div>
      <p dir="auto" style={{ whiteSpace: 'pre-line' }}>{i.brief}</p>
      <p>{`${many(i.postCount, POST[i.postKind] ?? i.postKind)} from each creator in ${many(i.postDays, 'day')}, for ${usd(i.payCents)}. ${many(i.places, 'creator')}, ${many(i.changes, 'round')} of changes.`}</p>
      <p className="muted">{`${i.countries.length ? i.countries.map(place).join(', ') : 'Every country'}. ${i.languages.length ? i.languages.map(language).join(', ') : 'Any language'}. Apply by ${i.applyBy}.`}</p>
      {i.flags.length ? <p className="message attention">{`Look closely: ${i.flags.map((f) => FLAG[f] ?? f).join('; ')}.`}</p> : null}
      {i.reports.length ? (
        <div className="message attention">
          <p>{`Open, and reported by ${i.reports.length === 1 ? '1 person' : `${i.reports.length} people`}:`}</p>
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
        <p className="muted">You are in this business, so someone else decides.</p>
      ) : (
        <>
          {declining ? (
            <>
              <div className="field">
                <label htmlFor={`${uid}-r`}>Reason</label>
                <select id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)}>
                  <option value="">Choose one</option>
                  {[...reasons].sort((a, b) => (REASON[a] ?? a).localeCompare(REASON[b] ?? b)).map((r) => (
                    <option key={r} value={r}>
                      {REASON[r] ?? r}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${uid}-n`}>What to change (the business reads this)</label>
                <textarea id={`${uid}-n`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            </>
          ) : null}
          <div className="row">
            {declining ? (
              <>
                <button type="button" className="button primary" disabled={busy} onClick={() => void act('decline')}>
                  {running ? 'Close the brief' : 'Decline'}
                </button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => { setDeclining(false); setProblem(''); }}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button type="button" className="button primary" disabled={busy} onClick={() => void act('approve')}>
                  {running ? 'Keep it open' : 'Approve'}
                </button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => setDeclining(true)}>
                  {running ? 'Close it' : 'Decline'}
                </button>
              </>
            )}
          </div>
        </>
      )}
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  );
}
