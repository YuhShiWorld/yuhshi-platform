'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { letter as L } from '@yuhshi/registers/letter';
import { Act } from './Act';
import { call } from '../lib/api';

/**
 * YuhLetter's desk (registers/letter.v1.json; build session M1): an issue makes itself from the approved YuhBlog posts
 * waiting for it; one person writes the note and sends it for approval, a second approves, and it then goes out by
 * itself. Totals only, never who.
 */
type Issue = { id: string; status: 'draft' | 'review' | 'approved'; note: string; day?: string | null; returned: string | null; approvedAt: string | null; createdAt: string; sent: number; opened: number; unsubscribed: number; posts: { id: string; title: string; topics: string[] }[]; mayApprove: boolean };
type Desk = { subscribers: number; waiting: { id: string; title: string }[]; issues: Issue[] };
const STATUS = { draft: 'Draft', review: 'Waiting for approval', approved: 'Approved' };
const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(iso));

export function LetterView({ announce }: { announce: (words: string) => void }) {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Desk>('GET', '/internal/v1/letter');
    if (r.ok) setDesk(r);
    else setError(r.message);
  }, []);
  useEffect(() => void load(), [load]);
  const act = async (path: string, body: object, said: string) => {
    const r = await call('POST', `/internal/v1/letter/issues${path}`, body);
    announce(r.ok ? said : r.message);
    if (!r.ok) setError(r.message);
    else void load();
    return r.ok;
  };
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">{L.name}</h1>
        <p className="muted">YuhShi’s news by email, only to people who confirmed. A second staff member approves each issue; then it goes to each person on their own day, in their language.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : null}
      {!desk ? (error ? null : <p role="status" className="muted">Loading</p>) : (
        <>
          <p className="muted">People on YuhLetter: {desk.subscribers}</p>
          <section className="stack" aria-labelledby="letter-next">
            <h2 id="letter-next">Next issue</h2>
            <div className="card review stack" data-part="card">
              {desk.waiting.length ? (
                <>
                  <ul className="list">{desk.waiting.map((p) => <li key={p.id}>{p.title}</li>)}</ul>
                  <div><button type="button" className="button primary" onClick={() => void act('', {}, 'The issue is made. Add a note, then send it for approval.')}>Make the issue</button></div>
                </>
              ) : <p className="muted">No approved YuhBlog posts are waiting. Nothing is sent when there is nothing new.</p>}
            </div>
          </section>
          <section className="stack" aria-labelledby="letter-issues">
            <h2 id="letter-issues">Issues</h2>
            {desk.issues.length ? <ul className="cards">{desk.issues.map((i) => <IssueCard key={`${i.id}-${i.status}`} i={i} act={act} />)}</ul> : <div className="empty" data-part="card"><p><strong>No issues yet.</strong></p></div>}
          </section>
        </>
      )}
    </div>
  );
}

function IssueCard({ i, act }: { i: Issue; act: (path: string, body: object, said: string) => Promise<boolean> }) {
  const id = useId();
  // Everyone has their own weekday, so it needs a week to reach all of them.
  const by = i.day ? new Date(new Date(`${i.day}T12:00:00.000Z`).getTime() - 8 * 86_400_000).toISOString() : null;
  const [note, setNote] = useState(i.note);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const step = async (body: object, said: string) => {
    setBusy(true);
    await act(`/${i.id}`, body, said);
    setBusy(false);
  };
  return (
    <li className="card review stack" data-part="card">
      <p><strong>{STATUS[i.status]}</strong><span className="muted"> · {day(i.approvedAt ?? i.createdAt)}</span></p>
      {i.day ? (
        <>
          <h3>YuhShi Day edition</h3>
          <p className="muted">It makes itself 30 days before YuhShi Day, {day(`${i.day}T12:00:00.000Z`)}, and goes to everyone on YuhLetter. It starts with the Day and never has a sponsor.{i.status === 'approved' ? '' : ` Approve it by ${day(by!)}, so it reaches everyone in time.`}</p>
        </>
      ) : null}
      {i.returned ? <p className="message attention">Sent back: {i.returned}</p> : null}
      {i.posts.length ? <ul className="list">{i.posts.map((p) => <li key={p.id}>{p.title}</li>)}</ul> : null}
      {i.status === 'draft' ? (
        <>
          <div className="field">
            <label htmlFor={`${id}-note`}>From YuhShi (optional)</label>
            <textarea id={`${id}-note`} rows={3} maxLength={L.issue.noteMax} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby={`${id}-hint`} />
            <p id={`${id}-hint`} className="muted">A short note at the top. It is translated by itself.</p>
          </div>
          <div className="row">
            <button type="button" className="button primary" disabled={busy} onClick={() => void step({ step: 'submit', note }, 'Sent for approval.')}>Send for approval</button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => void step({ step: 'save', note }, 'Saved.')}>Save</button>
            {i.day ? null : <button type="button" className="button secondary" disabled={busy} onClick={() => void step({ step: 'delete' }, 'Deleted. Its posts wait for the next issue.')}>Delete</button>}
          </div>
        </>
      ) : null}
      {i.status !== 'draft' && i.note ? <p style={{ whiteSpace: 'pre-line' }}><strong>From YuhShi: </strong>{i.note}</p> : null}
      {i.status === 'review' ? (
        <>
          {i.mayApprove ? null : <p className="muted">You made this issue or sent it, so someone else approves it.</p>}
          <div className="field">
            <label htmlFor={`${id}-why`}>What needs changing</label>
            <textarea id={`${id}-why`} rows={2} maxLength={L.issue.noteMax} value={why} onChange={(e) => setWhy(e.target.value)} />
          </div>
          <div className="row">
            {i.mayApprove ? <button type="button" className="button primary" disabled={busy} onClick={() => void step({ step: 'approve' }, 'Approved. It now goes out by itself.')}>Approve</button> : null}
            <Act type="button" className="button secondary" needs={[!why.trim() && 'Write why it goes back.']} disabled={busy} onClick={() => void step({ step: 'return', note: why }, 'Sent back.')}>Send back</Act>
          </div>
        </>
      ) : null}
      {i.status === 'approved' ? <p className="muted">Sent: {i.sent} · Opened on the web: {i.opened} · Unsubscribed: {i.unsubscribed}</p> : null}
    </li>
  );
}
