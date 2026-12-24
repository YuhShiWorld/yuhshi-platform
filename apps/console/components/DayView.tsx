'use client';

import { useCallback, useEffect, useState } from 'react';
import { dayDate, worldTimes, yuhshiDay } from '@yuhshi/registers/yuhshi-day';
import { call } from '../lib/api';

/**
 * YuhShi Day (registers/yuhshi-day.v1.json): it switches itself on and off everywhere. Staff can only pause a part of it
 * for safety and bring it back; every change says who and why. Nobody can move or start the day.
 */
type Pause = { id: string; part: string; reason: string; by: string | null; at: string; backBy: string | null; backAt: string | null };
const NAMES: Record<string, string> = { events: 'Day events', exchange: 'Exchange with anyone, anywhere', learn: 'Taster lessons', live: 'Live', market: 'Made around the world shelf', missions: 'World missions', stamp: 'The stamp', studio: 'Frame and stickers' };
const utc = (at: string | Date) => `${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(at))} UTC`;

export function DayView({ announce }: { announce: (words: string) => void }) {
  const [log, setLog] = useState<Pause[] | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setError('');
    const r = await call<{ log: Pause[]; now: string }>('GET', '/internal/v1/day');
    if (!r.ok) return setError(r.message);
    setLog(r.log);
    setNow(new Date(r.now));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const send = async (part: string, body: object, done: string) => {
    setBusy(true);
    setProblem('');
    const r = await call<{ log: Pause[] }>('POST', `/internal/v1/day/${part}`, body);
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    setLog(r.log);
    setOpen(null);
    setReason('');
    announce(done);
  };
  const year = now ? Math.max(yuhshiDay.when.firstYear, worldTimes(now.getUTCFullYear()).to > now ? now.getUTCFullYear() : now.getUTCFullYear() + 1) : null;
  const world = year ? worldTimes(year) : null;
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">YuhShi Day</h1>
        <p className="muted">The day switches itself on and off in each time zone. You can pause a part of it for safety and bring it back; nobody can move or start it. An exchange or call in progress is never cut off.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : !log || !world || !year ? (
        <p role="status" className="muted">Loading</p>
      ) : (
        <>
          <div className="card review stack" data-part="card">
            <h2>{now! >= world.from ? 'It is YuhShi Day somewhere now' : `Next: ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(`${dayDate(year)}T12:00:00Z`))}`}</h2>
            <p className="muted">Starts first in Kiribati, {utc(world.from)}. Ends last in American Samoa, {utc(world.to)}.</p>
          </div>
          <ul className="cards" aria-label="Parts of YuhShi Day">
            {[...yuhshiDay.parts].sort((a, b) => NAMES[a]!.localeCompare(NAMES[b]!, 'en')).map((part) => {
              const paused = log.find((p) => p.part === part && !p.backAt);
              return (
                <li key={part} className="card review stack" data-part="card">
                  <h2>{NAMES[part]}</h2>
                  <p className={paused ? undefined : 'muted'}>{paused ? <><strong>Paused</strong> by {paused.by ?? 'staff'}, {utc(paused.at)}: <bdi>{paused.reason}</bdi></> : 'On'}</p>
                  {open === part ? (
                    <div className="field">
                      <label htmlFor={`day-why-${part}`}>Why it is paused (the other staff read this)</label>
                      <textarea id={`day-why-${part}`} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
                    </div>
                  ) : null}
                  {open === part && problem ? <p className="error" role="alert">{problem}</p> : null}
                  <div className="row">
                    {paused ? (
                      <button type="button" className="button secondary" disabled={busy} onClick={() => void send(part, { pause: false }, `${NAMES[part]} is back on.`)}>Bring it back</button>
                    ) : open === part ? (
                      <>
                        <button type="button" className="button primary" disabled={busy} onClick={() => (reason.trim().length < 5 ? setProblem('Say why. The other staff read this.') : void send(part, { pause: true, reason }, `${NAMES[part]} is paused.`))}>Pause it</button>
                        <button type="button" className="button secondary" disabled={busy} onClick={() => { setOpen(null); setProblem(''); }}>Cancel</button>
                      </>
                    ) : (
                      <button type="button" className="button secondary" onClick={() => { setOpen(part); setReason(''); setProblem(''); }}>Pause for safety</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {log.length ? (
            <details>
              <summary>Every change</summary>
              <ul>
                {log.map((p) => <li key={p.id}>{NAMES[p.part] ?? p.part}: paused by {p.by ?? 'staff'}, {utc(p.at)} (<bdi>{p.reason}</bdi>){p.backAt ? `; back on by ${p.backBy ?? 'staff'}, ${utc(p.backAt)}` : ''}</li>)}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}
