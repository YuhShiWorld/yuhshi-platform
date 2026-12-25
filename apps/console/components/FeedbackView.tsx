'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { feedback as F } from '@yuhshi/registers/feedback';
import { leave } from '@yuhshi/registers/leave';
import { call } from '../lib/api';

/**
 * The YuhFeedback desk (B26, LOCKED; owner 2026-12-17): everything members send, by service, kind and status; the same
 * ideas grouped; Not planned with a reason the person sees; ratings per service with splits (groups under 5 hidden).
 * Staff with the Feedback role only; every look is logged by the server.
 */
type Item = { id: string; service: string; screen: string | null; kind: string; words: string; lang: string; context: Record<string, string>; route: string | null; status: string; reason: string | null; group: string | null; asked: number; sentAt: string; overdue: boolean; from: string | null };
type Rating = { service: string; n: number | null; average: number | null; splits: Record<string, Record<string, { n: number; average: number }>> };
type Left = { month: string; reasons: { reason: string; people: number }[]; hidden: boolean };

const reasonWords = leave.reasons.words as Record<string, string>;
const monthName = (m: string) => new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));
const kindName = (id: string) => F.kinds.find((k) => k.id === id)?.en ?? id;
const serviceName = (id: string) => F.services.find((s) => s.id === id)?.name ?? id;

export function FeedbackView({ announce }: { announce: (words: string) => void }) {
  const [view, setView] = useState<'desk' | 'ratings'>('desk');
  const [service, setService] = useState('');
  const [status, setStatus] = useState('received');
  const [items, setItems] = useState<Item[] | null>(null);
  const [ratings, setRatings] = useState<Rating[] | null>(null);
  const [left, setLeft] = useState<Left[]>([]);
  const [error, setError] = useState('');
  const ids = { service: useId(), status: useId() };

  const load = useCallback(async () => {
    setError('');
    const q = new URLSearchParams({ ...(service ? { service } : {}), ...(status ? { status } : {}) });
    const [a, b] = await Promise.all([call<{ items: Item[] }>('GET', `/internal/v1/feedback?${q}`), call<{ ratings: Rating[]; leaving?: Left[] }>('GET', `/internal/v1/feedback/ratings${service ? `?service=${service}` : ''}`)]);
    if (a.ok) setItems(a.items);
    else setError(a.message);
    if (b.ok) {
      setRatings(b.ratings);
      setLeft(b.leaving ?? []);
    }
  }, [service, status]);
  useEffect(() => {
    void load();
  }, [load]);

  const change = async (id: string, body: Record<string, string>) => {
    const r = await call('PUT', `/internal/v1/feedback/${id}`, body);
    if (!r.ok) return announce(r.message);
    announce('Saved. The person sees the new status.');
    void load();
  };

  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">{F.name.product}</h1>
        <p className="muted">What members tell us about every part of YuhShi. Only staff see it, and every look is logged. First look within {F.limits.firstLookDays} days.</p>
      </div>
      <div className="row" role="tablist" aria-label="YuhFeedback views">
        <button type="button" role="tab" aria-selected={view === 'desk'} className={`button ${view === 'desk' ? 'primary' : 'secondary'}`} onClick={() => setView('desk')}>Desk</button>
        <button type="button" role="tab" aria-selected={view === 'ratings'} className={`button ${view === 'ratings' ? 'primary' : 'secondary'}`} onClick={() => setView('ratings')}>Ratings</button>
      </div>
      <div className="card review stack" data-part="card">
        <div className="field">
          <label htmlFor={ids.service}>Service</label>
          <select id={ids.service} value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">All services</option>
            {F.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        {view === 'desk' ? (
          <div className="field">
            <label htmlFor={ids.status}>Status</label>
            <select id={ids.status} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Every status</option>
              {F.statuses.map((s) => <option key={s} value={s}>{(F.statusWords as Record<string, string>)[s]}</option>)}
            </select>
          </div>
        ) : null}
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : view === 'desk' ? (
        items === null ? <p role="status" className="muted">Loading</p> : items.length === 0 ? <div className="empty" data-part="card"><p><strong>Nothing here.</strong></p></div> : (
          <ul className="cards" aria-label="Feedback">
            {items.map((i) => <DeskCard key={i.id} i={i} onChange={change} />)}
          </ul>
        )
      ) : ratings === null ? (
        <p role="status" className="muted">Loading</p>
      ) : (
        <>
        {ratings.length === 0 ? <div className="empty" data-part="card"><p><strong>No ratings yet.</strong></p></div> : null}
        <ul className="cards" aria-label="Ratings">
          {ratings.map((r) => (
            <li key={r.service} className="card review stack" data-part="card">
              <p><strong>{serviceName(r.service)}</strong></p>
              <p>{r.n === null ? `Fewer than ${F.ratings.groupsFrom} ratings: hidden.` : `${r.average} of 5 from ${r.n} ratings`}</p>
              {Object.entries(r.splits).map(([k, groups]) => Object.keys(groups).length ? (
                <p key={k} className="muted">{k}: {Object.entries(groups).map(([g, v]) => `${g} ${v.average} (${v.n})`).join(' · ')}</p>
              ) : null)}
            </li>
          ))}
        </ul>
        {/* Why people left: totals for the month, never who. */}
        <h2>Why people left</h2>
        {left.length === 0 ? <p className="muted">Nobody has given a reason yet.</p> : (
          <ul className="cards" aria-label="Why people left">
            {left.map((m) => (
              <li key={m.month} className="card review stack" data-part="card">
                <p><strong>{monthName(m.month)}</strong></p>
                {m.reasons.map((r) => <p key={r.reason}>{reasonWords[r.reason] ?? r.reason}: {r.people}</p>)}
                {m.hidden ? <p className="muted">Reasons given by fewer than {leave.reasons.hideUnder} people are hidden.</p> : null}
              </li>
            ))}
          </ul>
        )}
        </>
      )}
    </div>
  );
}

function DeskCard({ i, onChange }: { i: Item; onChange: (id: string, body: Record<string, string>) => void }) {
  const [reason, setReason] = useState(i.reason ?? '');
  const reasonId = useId();
  return (
    <li className="card review stack" data-part="card">
      <p>
        <strong>{kindName(i.kind)}</strong>
        <span className="muted"> · {serviceName(i.service)} · {(F.statusWords as Record<string, string>)[i.status]}{i.asked > 1 ? ` · asked by ${i.asked}` : ''}{i.overdue ? ' · past the first-look target' : ''}{i.route ? ` · goes to ${i.route}` : ''}</span>
      </p>
      <p lang={i.lang}>{i.words}</p>
      {Object.keys(i.context).length ? <p className="muted">{Object.entries(i.context).map(([k, v]) => `${k}: ${v}`).join(' · ')}</p> : null}
      <div className="field">
        <label htmlFor={reasonId}>Reason the person sees (for Not planned)</label>
        <input id={reasonId} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={280} />
      </div>
      <div className="row">
        {F.statuses.filter((s) => s !== i.status).map((s) => (
          <button key={s} type="button" className="button secondary" onClick={() => onChange(i.id, { status: s, ...(reason ? { reason } : {}) })}>
            {(F.statusWords as Record<string, string>)[s]}
          </button>
        ))}
      </div>
    </li>
  );
}
