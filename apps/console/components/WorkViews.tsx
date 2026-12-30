'use client';

import { useEffect, useId, useState } from 'react';
import { RuleSelect } from './RuleCounts';
import { work as W } from '@yuhshi/registers/work';
import { call } from '../lib/api';
import { dollars, Handle, List, reasonOf, size, useDecision, useList, type Announce } from './MarketViews';
import { FileCheckWords, type FileCheck } from './FileCheckWords';
import { Go } from './Go';

/**
 * The YuhWork desk (session M3). Content staff check every service before anyone sees it. Safety staff take a service
 * down and open the work between two people only while it has an open problem or report; the server writes down each
 * look. Who is right in a problem is decided in YuhMarket safety, with every other order. Nobody decides on their own.
 */
interface Waiting { id: string; code: string; category: string; title: string; about: string; languages: string[]; from: number | null; days: number | null; pictures: { id: string; status: string }[]; by: string | null; country: string | null; own: boolean; isUpdate: boolean }
interface Found { id: string; code: string; title: string; category: string; by: string | null; shown: boolean; takenDown: boolean; own: boolean; reasons: string[] }
interface Open { id: string; title: string; problem: boolean; reasons: string[] }
interface FileRow { id: string; name: string; bytes: number; check?: FileCheck }
interface Job {
  id: string; title: string; brief: string; quoteNote: string | null; briefFiles: FileRow[];
  stages: { id: string; n: number; title: string; what: string; amount: number; days: number; revisions: number; number: string | null; step: string | null; dueAt: string | null; late: boolean; deliveries: { id: string; n: number; words: string; changes: string | null; at: string; files: FileRow[] }[] }[];
  notes: { id: string; by: 'buyer' | 'seller' | null; event: string | null; words: string; at: string }[];
}
const kind = (id: string) => W.categories.find((c) => c.id === id)?.label.en ?? id;
const when = (at: string) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
const WHO = { buyer: 'Buyer', seller: 'Seller' } as const;

export function WorkServicesView({ announce }: { announce: Announce }) {
  const waiting = useList<Waiting>('/internal/v1/work/services');
  return (
    <div className="stack">
      <div className="intro">
        <h1>YuhWork</h1>
        <p className="muted">Nobody sees a service until you approve it. Check that it is honest, digital, the person’s own work, and says what people get.</p>
      </div>
      <List label="Services waiting" none="No services waiting." list={waiting}>{(s) => <ServiceCard key={s.id} s={s} announce={announce} done={() => void waiting.load()} />}</List>
    </div>
  );
}

function ServiceCard({ s, announce, done }: { s: Waiting; announce: Announce; done: () => void }) {
  const [reason, setReason] = useState('');
  const { busy, problem, send } = useDecision(announce, done);
  const id = useId();
  const path = `/internal/v1/work/services/${s.id}`;
  return (
    <li className="card review" data-part="card" data-testid={`work-waiting-${s.id}`}>
      <div className="stack-sm">
        <div className="title">
          <span className="state">{s.isUpdate ? 'Change' : 'New service'}</span>
          <span className="name break">{s.title}</span>
        </div>
        <p className="muted small">{kind(s.category)} · {s.by ? <Handle name={s.by} /> : 'No username'}{s.country ? ` · ${s.country}` : ''} · code {s.code}</p>
        <blockquote className="quote"><p className="break">{s.about}</p></blockquote>
        <p className="small">{s.from === null ? 'No usual price' : `From ${dollars(s.from)}`} · {s.days === null ? 'no usual time' : `usually ${s.days} ${s.days === 1 ? 'day' : 'days'}`} · {s.languages.join(', ')}</p>
      </div>
      {s.pictures.length ? (
        <div className="row">
          {s.pictures.map((p, i) => (
            <a key={p.id} href={`${path}/picture/${p.id}`} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${path}/picture/${p.id}`} alt={`Example ${i + 1} of ${s.pictures.length}${p.status === 'held' ? ', held by the picture check' : ''}`} width={96} height={96} loading="lazy" style={{ objectFit: 'cover' }} />
            </a>
          ))}
        </div>
      ) : null}
      {s.pictures.some((p) => p.status === 'held') ? <p className="message attention">The picture check held a picture. Approving the service shows it.</p> : null}
      {s.own ? (
        <p className="message progress">This is your own service. Someone else must check it.</p>
      ) : (
        <>
          <div className="field">
            <label htmlFor={id}>Reason the person reads (needed to decline)</label>
            <textarea id={id} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {problem ? <p className="error" role="alert">{problem}</p> : null}
          <div className="row">
            <button type="button" className="button primary" disabled={Boolean(busy)} aria-busy={busy === 'yes'} onClick={() => void send('yes', path, { approve: true }, `Approved. ${s.title} is in YuhWork.`)}>Approve</button>
            <Go look="secondary" busy={Boolean(busy)} working={busy === 'no'} needs={[[!!reason.trim(), 'Write the reason first. The person reads it.', id]]} onClick={() => void send('no', path, { approve: false, reason }, 'Declined. The person reads your reason and can send it again.')}>Decline</Go>
          </div>
        </>
      )}
    </li>
  );
}

export function WorkSafetyView({ announce }: { announce: Announce }) {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const found = useList<Found>(`/internal/v1/work/find${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const [jobs, setJobs] = useState<Open[]>([]);
  useEffect(() => {
    let live = true;
    void call<{ jobs: Open[] }>('GET', '/internal/v1/work/find').then((r) => live && r.ok && setJobs(r.jobs ?? []));
    return () => {
      live = false;
    };
  }, []);
  const id = useId();
  return (
    <div className="stack">
      <div className="intro">
        <h1>YuhWork safety</h1>
        <p className="muted">Work between two people opens here only while it has an open problem or report, without their names, and each look is written down. Decide who is right in YuhMarket safety.</p>
      </div>
      <form className="row" role="search" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }}>
        <div className="field grow">
          <label htmlFor={id}>Find a service by code or @username</label>
          <input id={id} type="search" value={typed} maxLength={80} autoComplete="off" onChange={(e) => { setTyped(e.target.value); if (!e.target.value) setQ(''); }} />
        </div>
        <button type="submit" className="button secondary">Find</button>
      </form>
      <List label={q ? 'Found' : 'Reported services'} none={q ? 'No service with that code or username.' : 'No reported services.'} list={found}>{(s) => <SafetyCard key={s.id} s={s} announce={announce} done={() => void found.load()} />}</List>
      {jobs.length ? (
        <section className="stack-sm" aria-label="Work with a problem or report">
          <h2>Work with a problem or report</h2>
          <ul className="cards">{jobs.map((j) => <JobCard key={j.id} j={j} />)}</ul>
        </section>
      ) : null}
    </div>
  );
}

function SafetyCard({ s, announce, done }: { s: Found; announce: Announce; done: () => void }) {
  const [reason, setReason] = useState('');
  const [rule, setRule] = useState('');
  const { busy, problem, send } = useDecision(announce, done);
  const id = useId();
  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title">
          <span className={`state ${s.takenDown ? 'attention' : s.shown ? 'good' : ''}`}>{s.takenDown ? 'Taken down' : s.shown ? 'In YuhWork' : 'Not shown'}</span>
          <span className="name break">{s.title}</span>
        </div>
        <p className="muted small">{kind(s.category)} · {s.by ? <Handle name={s.by} /> : 'No username'} · code {s.code}</p>
        {s.reasons.length ? <p className="small">Reported for: {s.reasons.map(reasonOf).join(', ')}</p> : null}
      </div>
      {s.takenDown ? <p className="small">It comes back only when the person sends it again and it passes its check.</p> : s.own ? <p className="message progress">This is your own service. Someone else must decide.</p> : (
        <>
          <div className="field">
            <label htmlFor={id}>Reason the person reads</label>
            <textarea id={id} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <RuleSelect optional value={rule} onChange={setRule} />
          {problem ? <p className="error" role="alert">{problem}</p> : null}
          <div className="row"><Go look="danger" busy={Boolean(busy)} working={Boolean(busy)} needs={[[!!reason.trim(), 'Write the reason first. The person reads it.', id]]} onClick={() => void send('down', `/internal/v1/work/services/${s.id}/take-down`, { reason, ...(rule ? { rule } : {}) }, `${s.title} is taken down. Agreed work goes on.`)}>Take down</Go></div>
        </>
      )}
    </li>
  );
}

function JobCard({ j }: { j: Open }) {
  const [job, setJob] = useState<Job | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const look = async () => {
    if (open) return setOpen(false);
    setError('');
    const r = await call<{ job: Job }>('GET', `/internal/v1/work/jobs/${j.id}`);
    if (!r.ok) return setError(r.message);
    setJob(r.job);
    setOpen(true);
  };
  const files = (rows: FileRow[]) => (rows.length ? <ul className="stack-sm">{rows.map((f) => <li key={f.id} className="small break">{f.check === 'harmful' || f.check === 'checking' ? <span>{f.name}, {size(f.bytes)}</span> : <a href={`/internal/v1/work/jobs/${j.id}/files/${f.id}`}>{f.name}, {size(f.bytes)}</a>}<br /><FileCheckWords check={f.check} /></li>)}</ul> : null);
  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title">
          <span className="state attention">{j.problem ? 'Problem' : 'Report'}</span>
          <span className="name break">{j.title}</span>
        </div>
        {j.reasons.length ? <p className="small">Reported for: {j.reasons.map(reasonOf).join(', ')}</p> : null}
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="row"><button type="button" className="button secondary" aria-expanded={open} onClick={() => void look()}>{open ? 'Close the work' : 'Open the work'}</button></div>
      {open && job ? (
        <div className="stack-sm">
          <h3>What was asked</h3>
          <blockquote className="quote"><p className="break">{job.brief}</p></blockquote>
          {files(job.briefFiles)}
          {job.stages.map((s) => (
            <section key={s.id} className="stack-sm" aria-label={`Stage ${s.n}`}>
              <h3 className="break">Stage {s.n}: {s.title}</h3>
              <p className="small">{dollars(s.amount)} · {s.days} {s.days === 1 ? 'day' : 'days'} · {s.revisions} {s.revisions === 1 ? 'round' : 'rounds'} of changes{s.number ? ` · order ${s.number}` : ' · not paid'}{s.dueAt ? ` · due ${when(s.dueAt)}` : ''}{s.late ? ' · late' : ''}</p>
              {s.what ? <p className="break">{s.what}</p> : null}
              {s.deliveries.map((d) => (
                <div key={d.id} className="stack-sm">
                  <p><strong>Delivery {d.n}</strong> <span className="muted small">{when(d.at)}</span></p>
                  {d.words ? <p className="break">{d.words}</p> : null}
                  {files(d.files)}
                  {d.changes ? <p className="small break">Changes asked for: {d.changes}</p> : null}
                </div>
              ))}
            </section>
          ))}
          <h3>Messages</h3>
          <ul className="stack-sm">{job.notes.map((n) => <li key={n.id} className="small break"><strong>{n.by ? WHO[n.by] : 'YuhShi'}</strong> {n.event ? n.event.replace(/-/g, ' ') : n.words} <span className="muted">{when(n.at)}</span></li>)}</ul>
        </div>
      ) : null}
    </li>
  );
}
