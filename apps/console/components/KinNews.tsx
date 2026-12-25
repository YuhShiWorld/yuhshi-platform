'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { kin } from '@yuhshi/registers/kin';
import { call } from '../lib/api';
import { interestWords } from '../lib/kin';

/**
 * What YuhShi announces in a YuhKin (registers/kin.v1.json announcements): one person of the content team writes it,
 * someone else approves it, and it ends by itself. People see it signed YuhShi, never who wrote it.
 */
const A = kin.announcements;
type Group = { id: string; interest: string; core: boolean; name: string | null };
type Item = { id: string; group: Group; words: string; days: number; by: string | null; yours: boolean; at: string; open: boolean; until: string | null };
const nameOf = (g: Group) => (g.core ? (interestWords[g.interest] ?? g.interest) : `${g.name} (${interestWords[g.interest] ?? g.interest})`);
const days = (n: number) => (n === 1 ? '1 day' : `${n} days`);

export function KinNews({ announce }: { announce: (words: string) => void }) {
  const ids = { group: useId(), words: useId(), days: useId(), hint: useId() };
  const [data, setData] = useState<{ groups: Group[]; items: Item[] } | null>(null);
  const [error, setError] = useState('');
  const [group, setGroup] = useState('');
  const [words, setWords] = useState('');
  const [long, setLong] = useState(A.daysStart);
  const [problem, setProblem] = useState('');
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError('');
    const r = await call<{ groups: Group[]; items: Item[] }>('GET', '/internal/v1/kin/announcements');
    if (r.ok) setData({ groups: [...(r.groups ?? [])].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en')), items: r.items ?? [] });
    else setError(r.message);
  }, []);
  useEffect(() => void load(), [load]);
  const send = async () => {
    if (!group) return setProblem('Choose the group.');
    if (!words.trim()) return setProblem('Write what to tell them.');
    setProblem('');
    setBusy('new');
    const r = await call('POST', '/internal/v1/kin/announcements', { group, words, days: long });
    setBusy(null);
    if (!r.ok) return setProblem(r.message);
    setWords('');
    announce('Sent for approval. Someone else of the content team approves it.');
    void load();
  };
  const act = async (it: Item, what: 'approve' | 'end') => {
    setBusy(it.id);
    const r = await call('POST', `/internal/v1/kin/announcements/${it.id}`, { do: what });
    setBusy(null);
    if (!r.ok) return setProblems((p) => ({ ...p, [it.id]: r.message }));
    setProblems((p) => ({ ...p, [it.id]: '' }));
    announce(what === 'approve' ? `It shows in ${nameOf(it.group)} now.` : 'Taken down.');
    void load();
  };
  return (
    <section className="stack" aria-label="Announcements">
      <h2>Announcements</h2>
      <p className="muted">Something everyone in a group should know, like a change in YuhKin or a safety note. It shows above the posts, signed YuhShi. Never for advertising.</p>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : data === null ? (
        <p role="status" className="muted">
          Loading
        </p>
      ) : (
        <>
          {data.items.length ? (
            <ul className="cards" aria-label="Announcements waiting and showing">
              {data.items.map((it) => (
                <li key={it.id} data-part="card" className="card review stack">
                  <p>
                    <strong dir="auto">{nameOf(it.group)}</strong>
                    <span className="muted"> · {it.open ? `Shows until ${new Date(it.until!).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}` : `Waiting for approval · ${days(it.days)}`}</span>
                    {it.by ? <span className="muted" dir="ltr"> · @{it.by.replace(/([._])/g, '$1\u200b')}</span> : null}
                  </p>
                  <p dir="auto">{it.words}</p>
                  {!it.open && it.yours ? <p className="muted">You wrote this, so someone else approves it.</p> : null}
                  {problems[it.id] ? (
                    <p className="error" role="alert">
                      {problems[it.id]}
                    </p>
                  ) : null}
                  <div className="row">
                    {!it.open && !it.yours ? (
                      <button type="button" className="button primary" disabled={busy === it.id} onClick={() => void act(it, 'approve')}>
                        Approve
                      </button>
                    ) : null}
                    <button type="button" className="button secondary" disabled={busy === it.id} onClick={() => void act(it, 'end')}>
                      Take down
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty" data-part="card">
              <p>
                <strong>No announcements.</strong>
              </p>
            </div>
          )}
          <form
            className="card review stack"
            data-part="card"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <h3>Write one</h3>
            <div className="field">
              <label htmlFor={ids.group}>Group</label>
              <select id={ids.group} value={group} onChange={(e) => setGroup(e.target.value)}>
                <option value="">Choose a group</option>
                {data.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {nameOf(g)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={ids.words}>What to tell them</label>
              <textarea id={ids.words} rows={3} maxLength={A.max} value={words} onChange={(e) => setWords(e.target.value)} aria-describedby={ids.hint} dir="auto" />
              <p id={ids.hint} className="muted">
                Up to {A.max} characters. People read it in their own language.
              </p>
            </div>
            <div className="field">
              <label htmlFor={ids.days}>How long it shows</label>
              <select id={ids.days} value={long} onChange={(e) => setLong(Number(e.target.value))}>
                {A.days.map((d) => (
                  <option key={d} value={d}>
                    {days(d)}
                  </option>
                ))}
              </select>
            </div>
            {problem ? (
              <p className="error" role="alert">
                {problem}
              </p>
            ) : null}
            <div>
              <button type="submit" className="button primary" disabled={busy === 'new'}>
                Send for approval
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
