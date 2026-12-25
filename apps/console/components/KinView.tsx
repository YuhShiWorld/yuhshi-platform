'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { call } from '../lib/api';
import { interestWords, kinPostIdFrom, kinReplyIdFrom } from '../lib/kin';
import { KinNews } from './KinNews';

/**
 * YuhKin (MVP2; owner 2026-12-16: "YuhShi's list + proposals"): staff with the content role answer the groups members
 * propose (decline always says why, the person reads it); safety staff hide a reported post by its id.
 */
type Item = { id: string; interest: string; name: string | null; about: string | null; by: string | null; at: string };

export function KinView({ announce }: { announce: (words: string) => void }) {
  const ids = { post: useId(), postHint: useId() };
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [post, setPost] = useState('');
  const [postProblem, setPostProblem] = useState('');

  const load = useCallback(async () => {
    setError('');
    const r = await call<{ items: Item[] }>('GET', '/internal/v1/kin/proposals');
    if (r.ok) setItems(r.items);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const answer = async (it: Item, approve: boolean) => {
    const reason = (reasons[it.id] ?? '').trim();
    if (!approve && !reason) return setProblems((p) => ({ ...p, [it.id]: 'Say why it is not approved: the person reads this.' }));
    setBusy(it.id);
    const r = await call('POST', `/internal/v1/kin/proposals/${it.id}`, approve ? { approve: true } : { approve: false, reason });
    setBusy(null);
    if (!r.ok) return setProblems((p) => ({ ...p, [it.id]: r.message }));
    announce(approve ? `${it.name} is open. The person is told.` : 'Not approved. The person is told why.');
    void load();
  };
  const hide = async () => {
    const id = kinPostIdFrom(post);
    const answer = kinReplyIdFrom(post);
    if (!id && !answer) return setPostProblem('Paste the id as it shows in the report: kpo_ for a post, krp_ for a reply.');
    setPostProblem('');
    const r = await call('POST', answer ? `/internal/v1/kin/replies/${answer}/hide` : `/internal/v1/kin/posts/${id}/hide`);
    if (!r.ok) return setPostProblem(r.message);
    announce(answer ? 'The reply is hidden from everyone.' : 'The post is hidden from everyone.');
    setPost('');
  };

  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">YuhKin</h1>
        <p className="muted">Worldwide interest groups. Members propose groups under an interest; approve the ones that fit, or say plainly why not. Never because of who someone is.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : items === null ? (
        <p role="status" className="muted">
          Loading
        </p>
      ) : items.length === 0 ? (
        <div className="empty" data-part="card">
          <p>
            <strong>No proposals waiting.</strong>
          </p>
        </div>
      ) : (
        <ul className="cards" aria-label="Proposals waiting">
          {items.map((it) => (
            <li key={it.id} data-part="card" className="card review stack">
              <p>
                <strong dir="auto">{it.name}</strong>
                <span className="muted"> · {interestWords[it.interest] ?? it.interest}</span>
                {it.by ? <span className="muted" dir="ltr"> · @{it.by.replace(/([._])/g, '$1​')}</span> : null}
              </p>
              {it.about ? (
                <p className="muted" dir="auto">
                  {it.about}
                </p>
              ) : null}
              <div className="field">
                <label htmlFor={`why-${it.id}`}>Why not (only if you don’t approve)</label>
                <textarea id={`why-${it.id}`} rows={2} maxLength={300} value={reasons[it.id] ?? ''} onChange={(e) => setReasons((r) => ({ ...r, [it.id]: e.target.value }))} />
              </div>
              {problems[it.id] ? (
                <p className="error" role="alert">
                  {problems[it.id]}
                </p>
              ) : null}
              <div className="row">
                <button type="button" className="button primary" disabled={busy === it.id} onClick={() => void answer(it, true)}>
                  Approve
                </button>
                <button type="button" className="button secondary" disabled={busy === it.id} onClick={() => void answer(it, false)}>
                  Don’t approve
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <KinNews announce={announce} />
      <form
        className="card review stack"
        data-part="card"
        onSubmit={(e) => {
          e.preventDefault();
          void hide();
        }}
      >
        <h2>Hide a reported post or reply</h2>
        <div className="field">
          <label htmlFor={ids.post}>Post or reply</label>
          <input id={ids.post} value={post} onChange={(e) => setPost(e.target.value)} aria-describedby={ids.postHint} autoComplete="off" spellCheck={false} />
          <p id={ids.postHint} className="muted">
            Its id from the report. Needs the safety role.
          </p>
        </div>
        {postProblem ? (
          <p className="error" role="alert">
            {postProblem}
          </p>
        ) : null}
        <div>
          <button type="submit" className="button secondary">
            Hide it
          </button>
        </div>
      </form>
    </div>
  );
}
