'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { yuhpartners as R, type PartnerReason, type PartnerState, type Programme } from '@yuhshi/registers/yuhpartners';
import { call } from '../lib/api';
import { breakable } from './CasesView';

/** YuhPartners (registers/yuhpartners.v1.json): people who asked to be partners, and the partners there are. Nobody decides about themselves. */
type Item = { id: string; at: string; programme: Programme; state: PartnerState; words: string; sentAt: string | null; person: string | null; country: string | null; business: string | null; paying: number; addedMinor: number; canAct: boolean };
type Did = 'approve' | 'decline' | 'pause' | 'resume' | 'end';
type Loaded = { items: Item[]; reasons: PartnerReason[]; steps: Array<{ id: string; did: Did; reason: PartnerReason | null; by: string | null; at: string }> };
const DID: Record<Did, string> = { approve: 'Approved', decline: 'Declined', pause: 'Paused', resume: 'Started again', end: 'Ended' };
const BUTTON: Record<Did, string> = { approve: 'Approve', decline: 'Decline', pause: 'Pause', resume: 'Start again', end: 'End' };
const KIND: Record<Programme, string> = { affiliate: 'Affiliate', reseller: 'Reseller', integration: 'Integration' };
const REASON: Record<PartnerReason, string> = {
  rules: 'Breaks a rule of YuhPartners', misleading: 'What people were told isn’t true or clear', spam: 'People got messages they didn’t ask for', unclear: 'We can’t tell how they would do it', 'not-now': 'We can’t take this on now',
};
/** Which steps each state has; the first is the main one. */
const CAN: Partial<Record<PartnerState, Did[]>> = { waiting: ['approve', 'decline'], in: ['pause', 'end'], paused: ['resume', 'end'] };
const NEEDS_WHY: Did[] = ['decline', 'pause', 'end'];
const DONE: Record<Did, string> = {
  approve: 'Approved. They get a notice.', decline: 'Declined. They get a notice.', pause: 'Paused. Their link stops, and their shares wait.', resume: 'Started again. Their link works.', end: 'Ended. Shares that were waiting are not paid.',
};
/** Inside a sentence only the first letter changes: Yuh names keep theirs. */
const inside = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const place = (c: string) => new Intl.DisplayNames('en', { type: 'region' }).of(c) ?? c;
const Name = ({ name }: { name: string }) => <span dir="ltr" className="break">{breakable(`@${name}`)}</span>;

export function YuhpartnersView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/yuhpartners');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const waiting = data?.items.filter((i) => i.state === 'waiting') ?? [];
  const there = data?.items.filter((i) => i.state !== 'waiting') ?? [];
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">YuhPartners</h1>
        <p className="muted">People who asked to bring others to YuhShi for a share, or to build something with us. Every one gets an answer.</p>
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
          <h2>Waiting for an answer</h2>
          {waiting.length ? null : <p className="message good">Nobody is waiting.</p>}
          {waiting.map((i) => <PartnerCard key={`${i.id}-${i.at}`} item={i} reasons={data.reasons} onChange={setData} announce={announce} />)}
          {there.length ? <h2>Partners</h2> : null}
          {there.map((i) => <PartnerCard key={`${i.id}-${i.at}`} item={i} reasons={data.reasons} onChange={setData} announce={announce} />)}
          {data.steps.length ? (
            <details>
              <summary>What happened</summary>
              <ul>
                {data.steps.map((s, n) => (
                  <li key={n}>
                    {DID[s.did]}
                    {s.reason ? `: ${inside(REASON[s.reason])}` : ''}
                    {s.by ? <>, <Name name={s.by} /></> : null}
                    <span className="muted break">{`, ${when(s.at)}, partner ${s.id}`}</span>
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

function PartnerCard({ item: i, reasons, onChange, announce }: { item: Item; reasons: PartnerReason[]; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [doing, setDoing] = useState<Did | null>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (did: Did) => {
    const why = NEEDS_WHY.includes(did);
    if (why && !reason) return setProblem('Choose the reason. They read it.');
    if (did === 'approve' && i.programme === 'integration' && !note.trim()) return setProblem('Say what happens next. They read this.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/yuhpartners/${encodeURIComponent(i.id)}`, { did, at: i.at, note, ...(why ? { reason } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(DONE[did]);
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h3 id={`${uid}-h`}>
          <span>
            {KIND[i.programme]}
            {i.business ? <>, <bdi>{i.business}</bdi></> : null}
          </span>
        </h3>
        <p className="muted">
          {i.person ? <Name name={i.person} /> : 'Someone whose account is gone'}
          {i.country ? ` (${place(i.country)})` : ''}
          {i.sentAt ? `, asked ${when(i.sentAt)}` : ''}
          {i.state === 'paused' ? ', paused' : ''}
        </p>
      </div>
      <p dir="auto" style={{ whiteSpace: 'pre-line' }}>{breakable(i.words)}</p>
      {i.state !== 'waiting' && i.programme !== 'integration' ? (
        <p className="muted">{`${i.paying} paying now. ${(i.addedMinor / 100).toLocaleString('en', { style: 'currency', currency: 'USD' })} added so far.`}</p>
      ) : null}
      {!i.canAct ? (
        <p className="muted">This is you, so someone else decides.</p>
      ) : (
        <>
          {doing && NEEDS_WHY.includes(doing) ? (
            <div className="field">
              <label htmlFor={`${uid}-r`}>Reason (they read this)</label>
              <select id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Choose one</option>
                {[...reasons].sort((a, b) => REASON[a].localeCompare(REASON[b])).map((r) => (
                  <option key={r} value={r}>
                    {REASON[r]}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {doing || (i.state === 'waiting' && i.programme === 'integration') ? (
            <div className="field">
              <label htmlFor={`${uid}-n`}>{i.state === 'waiting' && i.programme === 'integration' && !doing ? 'What happens next (they read this)' : 'A few words for them, if it helps'}</label>
              <textarea id={`${uid}-n`} rows={3} dir="auto" maxLength={R.apply.noteMax} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          ) : null}
          {problem ? (
            <p className="error" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="row">
            {doing ? (
              <>
                <button type="button" className="button primary" disabled={busy} onClick={() => void act(doing)}>
                  {BUTTON[doing]}
                </button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => { setDoing(null); setProblem(''); }}>
                  Cancel
                </button>
              </>
            ) : (
              (CAN[i.state] ?? []).map((d) => (
                <button key={d} type="button" className={d === 'approve' || d === 'resume' ? 'button primary' : 'button secondary'} disabled={busy} onClick={() => { if (NEEDS_WHY.includes(d)) { setDoing(d); setProblem(''); } else void act(d); }}>
                  {BUTTON[d]}
                </button>
              ))
            )}
          </div>
        </>
      )}
    </section>
  );
}
