'use client';

import { Fragment, useCallback, useEffect, useId, useState } from 'react';
import { meeting } from '@yuhshi/registers/meeting';
import { Act } from './Act';
import { call } from '../lib/api';

/**
 * First meetings (registers/meeting.v1.json review): YuhShis between two people who are both new, with turns nobody has
 * read yet. Read, or made into a safety report that someone else decides. Both people were told on the YuhShi itself.
 */
type Item = { id: string; status: string; at: string; people: Array<{ userId: string; username: string | null }>; turns: Array<{ by: number; step: string; words: string | null; card: string | null; at: string; removed: boolean; has: string[]; read: boolean }> };
type Board = { items: Item[]; reasons: Array<{ id: string; words: string }> };

function Card({ x, reasons, act }: { x: Item; reasons: Board['reasons']; act: (id: string, body: object, done: string) => Promise<string | null> }) {
  const id = useId();
  const [telling, setTelling] = useState(false);
  const [about, setAbout] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const name = (i: number) => (x.people[i]?.username ? `@${x.people[i]!.username}` : 'Deleted account');
  /** A long username breaks only at a full stop or an underscore. */
  const named = (i: number) => <bdi>{name(i).split(/(?<=[._])/).map((part, n) => <Fragment key={n}>{n ? <wbr /> : null}{part}</Fragment>)}</bdi>;
  const run = async (body: object, done: string) => {
    setBusy(true);
    setProblem((await act(x.id, { turns: x.turns.length, ...body }, done)) ?? '');
    setBusy(false);
  };
  return (
    <li className="card review stack" data-part="card">
      <h2>{named(0)} and {named(1)}</h2>
      <p className="muted">Started {new Date(x.at).toLocaleString('en-GB', { timeZone: 'UTC' })} UTC</p>
      <ul>
        {x.turns.map((t, i) => (
          <li key={i} className="stack-sm">
            <p><strong>{named(t.by)}</strong>{t.read ? '' : ' · new'}{t.has.length ? ` · with a ${t.has.map((h) => (h === 'sound' ? 'sound file' : h)).join(' and a ')}` : ''}</p>
            <p dir="auto">{t.removed ? 'Turn removed by its writer' : (t.words ?? (t.card ? `Card: ${t.card}` : 'No words'))}</p>
          </li>
        ))}
      </ul>
      {telling ? (
        <>
          <div className="field"><label htmlFor={`${id}-a`}>About</label><select id={`${id}-a`} value={about} onChange={(e) => setAbout(e.target.value)}><option value="">Choose a person</option>{x.people.map((p, i) => <option key={p.userId} value={p.userId}>{name(i)}</option>)}</select></div>
          <div className="field"><label htmlFor={`${id}-r`}>What is wrong</label><select id={`${id}-r`} value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Choose a reason</option>{reasons.map((r) => <option key={r.id} value={r.id}>{r.words}</option>)}</select></div>
          <div className="field"><label htmlFor={`${id}-n`}>Note for whoever decides</label><textarea id={`${id}-n`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </>
      ) : null}
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      <div className="row">
        {telling ? (
          <>
            <Act type="button" className="button danger" needs={[!about && 'Choose the person it is about.', !reason && 'Choose a reason.']} disabled={busy} onClick={() => void run({ about, reason, note }, 'Reported. Someone else decides it, in Safety.')}>Send the report</Act>
            <button type="button" className="button secondary" disabled={busy} onClick={() => setTelling(false)}>Cancel</button>
          </>
        ) : (
          <>
            <button type="button" className="button primary" disabled={busy} onClick={() => void run({}, 'Marked as read.')}>Nothing wrong</button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => setTelling(true)}>Report…</button>
          </>
        )}
      </div>
    </li>
  );
}

export function FirstMeetingsView({ announce }: { announce: (words: string) => void }) {
  const [b, setB] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Board>('GET', '/internal/v1/first-meetings');
    if (r.ok) setB(r);
    else setError(r.message);
  }, []);
  useEffect(() => void load(), [load]);
  const act = async (id: string, body: object, done: string) => {
    const r = await call<Board>('POST', `/internal/v1/first-meetings/${id}/read`, body);
    if (!r.ok) return r.message;
    setB(r);
    announce(done);
    return null;
  };
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">First meetings</h1>
        <p className="muted">YuhShis between two people who have each finished fewer than {meeting.newUntil.finished}. Both are told that a person reads theirs. Read what is new; report what breaks the Community Guidelines. Every look is recorded.</p>
      </div>
      {error ? <div className="message attention" role="alert"><p>{error}</p><button type="button" className="button secondary" onClick={() => void load()}>Try again</button></div>
        : !b ? <p role="status" className="muted">Loading</p>
        : b.items.length ? <ul className="cards" aria-label="YuhShis to read">{b.items.map((x) => <Card key={`${x.id}-${x.turns.length}`} x={x} reasons={b.reasons} act={act} />)}</ul>
        : <div className="empty" data-part="card"><p><strong>Everything is read.</strong></p><p>New turns between two new people show here.</p></div>}
    </div>
  );
}
