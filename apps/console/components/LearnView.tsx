'use client';

import { useCallback, useEffect, useState } from 'react';
import { Act } from './Act';
import { call } from '../lib/api';

/**
 * YuhLearn (registers/learn.v1.json course.paid): paid YuhCourses waiting before anyone can see them. Two different
 * people approve each one, never its teacher; a refusal says what to change, and the teacher reads it.
 */
type Waiting = { id: string; title: string; about: string | null; subject: string; level: string; outcomes: string[]; priceCents: number | null; teacher: string | null; approvals: number; youApproved: boolean; lessons: Array<{ id: string; title: string | null; about: string | null; seconds: number; preview: boolean }> };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** A subject or level code as words people read: 'health-and-fitness' is Health and fitness. */
const plain = (code: string) => (code[0]!.toUpperCase() + code.slice(1)).replace(/-/g, ' ');

export function LearnView({ announce }: { announce: (words: string) => void }) {
  const [items, setItems] = useState<Waiting[] | null>(null);
  const [needed, setNeeded] = useState(2);
  const [error, setError] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError('');
    const r = await call<{ courses: Waiting[]; needed: number }>('GET', '/internal/v1/learn/courses');
    if (!r.ok) return setError(r.message);
    setItems(r.courses);
    setNeeded(r.needed);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const decide = async (c: Waiting, approve: boolean) => {
    const reason = (reasons[c.id] ?? '').trim();
    if (!approve && !reason) return setProblems((p) => ({ ...p, [c.id]: 'Say what needs to change: the teacher reads this.' }));
    setBusy(c.id);
    const r = await call<{ status: string }>('POST', `/internal/v1/learn/courses/${c.id}/decide`, approve ? { approve: true } : { approve: false, reason });
    setBusy(null);
    if (!r.ok) return setProblems((p) => ({ ...p, [c.id]: r.message }));
    announce(!approve ? 'Sent back. The teacher sees what to change.' : r.status === 'open' ? `${c.title} is open.` : 'Approved. A different person gives the second approval.');
    void load();
  };
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">YuhLearn</h1>
        <p className="muted">Paid YuhCourses waiting. Watch the lessons, check they teach what the course says, then approve or send it back. {needed} different people approve each one.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : items === null ? (
        <p role="status" className="muted">Loading</p>
      ) : !items.length ? (
        <div className="empty" data-part="card"><p><strong>No YuhCourses waiting.</strong></p></div>
      ) : (
        <ul className="cards" aria-label="YuhCourses waiting">
          {items.map((c) => (
            <li key={c.id} data-part="card" className="card review stack">
              <h2 dir="auto">{c.title}</h2>
              <p className="muted">
                {c.teacher ? <><bdi dir="ltr">@{c.teacher.replace(/([._])/g, '$1\u200b')}</bdi> · </> : null}
                {plain(c.subject)} · {c.level === 'any' ? 'Any level' : plain(c.level)} · US${((c.priceCents ?? 0) / 100).toFixed(2)} · {c.approvals} of {needed} approvals
              </p>
              {c.about ? <p dir="auto">{c.about}</p> : null}
              {c.outcomes.length ? <ul>{c.outcomes.map((o, k) => <li key={k}><bdi>{o}</bdi></li>)}</ul> : null}
              {c.lessons.map((l) => (
                <details key={l.id}>
                  <summary style={{ marginBottom: 'var(--yh-space-sm)' }}><bdi>{l.title ?? 'Untitled'}</bdi> · {clock(l.seconds)}{l.preview ? ' · free preview' : ''}</summary>
                  <video className="review-video" src={`/internal/v1/learn/lessons/${l.id}/file`} controls muted preload="none" aria-label={`Video: ${l.title ?? 'untitled'}`} />
                  {l.about ? <p className="muted" dir="auto">{l.about}</p> : null}
                </details>
              ))}
              <div className="field">
                <label htmlFor={`learn-why-${c.id}`}>What needs to change (only to send it back)</label>
                <textarea id={`learn-why-${c.id}`} rows={2} maxLength={500} value={reasons[c.id] ?? ''} onChange={(e) => setReasons((r) => ({ ...r, [c.id]: e.target.value }))} />
              </div>
              {problems[c.id] ? <p className="error" role="alert">{problems[c.id]}</p> : null}
              {c.youApproved ? <p className="muted">You approved this. A different person gives the second approval.</p> : null}
              <div className="row">
                <Act type="button" className="button primary" needs={[c.youApproved && 'You already approved it. A second person has to approve it too.']} disabled={busy === c.id} onClick={() => void decide(c, true)}>Approve</Act>
                <button type="button" className="button secondary" disabled={busy === c.id} onClick={() => void decide(c, false)}>Send back</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
