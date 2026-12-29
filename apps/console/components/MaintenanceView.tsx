'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { backState, closeChecks, maintenance as R, stops, type Ask, type Check, type Maintenance, type MaintenanceReason, type MaintenanceScope } from '@yuhshi/registers/maintenance';
import { call } from '../lib/api';
import { Checks } from './Checks';

/** The one switch that closes YuhShi for maintenance (registers/maintenance.v1.json): on, off or planned, and everything to know first. */
type Now = Maintenance & { id: string; door: string };
type Desk = { now: Now | null; running: { calls: number; paying: number }; trouble: string[]; log: { did: string; at: string; by: string | null; note: string | null }[] };
const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ');
/** A time typed in this computer's own time zone. */
const fromBox = (v: string) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const toBox = (iso: string | null) => (iso ? new Date(Date.parse(iso) - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
const DID: Record<string, string> = { closed: 'Closed YuhShi', planned: 'Planned it', opened: 'Opened YuhShi', 'called off': 'Called it off', changed: 'Changed the words or the time' };

export function MaintenanceView({ announce }: { announce: (words: string) => void }) {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const r = await call<Desk>('GET', '/internal/v1/maintenance');
    if (r.ok) (setDesk(r), setError(''));
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [load]);
  const send = async (path: string, body: object, said: string): Promise<{ words: string; field?: string } | null> => {
    const r = await call<Desk>('POST', path, body);
    if (!r.ok) {
      if (r.code === 'conflict') void load();
      return { words: r.message };
    }
    setDesk(r);
    announce(said);
    return null;
  };
  const now = desk?.now ?? null;
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">Maintenance</h1>
        <p className="muted">One switch closes YuhShi for everyone and opens it again. Get help now, reporting someone, YuhSupport, the status page and this Console never close.</p>
      </div>
      {error ? <div className="message attention" role="alert"><p>{error}</p><button type="button" className="button secondary" onClick={() => void load()}>Try again</button></div> : null}
      {!desk ? (error ? null : <p role="status" className="muted">Loading</p>) : (
        <>
          <div className="card review stack" data-part="card">
            <p className="switch-state" data-on={now?.on ? 'closed' : 'open'}><strong>{now?.on ? `Closed: ${R.scopes[now.scope].name}` : 'YuhShi is open'}</strong></p>
            {now ? <p>{now.on ? 'Since' : 'Planned for'} {when(now.startsAt)}{now.backAt ? ` · back about ${when(now.backAt)}` : ' · no time given'}</p> : null}
            {now && !now.on && R.scopes[now.scope].app ? <p className="muted">People in the app read it from a day before, and it stays in view for the last {R.notice.lastMinutes} minutes.</p> : null}
          </div>
          {now ? <Open key={now.id} now={now} desk={desk} send={send} /> : <Close running={desk.running} send={send} />}
          {desk.log.length ? (
            <section className="card review stack" data-part="card">
              <h2>What was done</h2>
              <ul className="plain">{desk.log.map((l) => <li key={l.at + l.did}>{DID[l.did] ?? l.did}{l.by ? ` · @${l.by}` : ''} <span className="muted">{when(l.at)}</span>{l.note ? <> · {l.note}</> : null}</li>)}</ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

type Send = (path: string, body: object, said: string) => Promise<{ words: string; field?: string } | null>;

function Close({ running, send }: { running: Desk['running']; send: Send }) {
  const id = useId();
  const [ask, setAsk] = useState<Ask>({ scope: 'all', reason: null, words: '', when: 'now', startsAt: null, backAt: null, typed: '', seen: [] });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState('');
  const put = (p: Partial<Ask>) => (setAsk((a) => ({ ...a, ...p })), setRefused(''));
  const checks = closeChecks(ask, new Date(), running);
  // Errors speak once someone has tried; what is true whatever they write (people in calls) is said straight away.
  const shown = checks.filter((c) => tried || c.level === 'attention' || (c.level === 'warning' && c.id !== 'no-back'));
  const at = (field: string) => (tried ? checks.find((c) => c.field === field && c.level === 'error') : undefined);
  const wrong = (field: string) => ({ 'aria-invalid': !!at(field), 'aria-describedby': at(field) ? `${id}-${field}-p` : undefined });
  const say = (field: string) => (at(field) ? <p id={`${id}-${field}-p`} className="field-problem">{at(field)!.words} {at(field)!.todo}</p> : null);
  const later = ask.when === 'later';
  const go = async () => {
    setTried(true);
    if (stops(checks, ask.seen).length) return;
    setBusy(true);
    const no = await send('/internal/v1/maintenance', ask, later ? 'It is planned. People are told ahead.' : 'YuhShi is closed.');
    setBusy(false);
    setRefused(no?.words ?? '');
  };
  return (
    <form className="card review stack" data-part="card" noValidate onSubmit={(e) => (e.preventDefault(), void go())}>
      <h2>Close YuhShi</h2>
      <fieldset className="picker" id={`${id}-scope`} tabIndex={-1}>
        <legend>What closes</legend>
        {(Object.keys(R.scopes) as MaintenanceScope[]).map((s) => <label key={s} className="check"><input type="radio" name={`${id}-scope`} checked={ask.scope === s} onChange={() => put({ scope: s })} /> {R.scopes[s].name}</label>)}
        {say('scope')}
      </fieldset>
      <div className="field">
        <label htmlFor={`${id}-reason`}>Why <span className="needed">needed</span></label>
        <select id={`${id}-reason`} value={(ask.reason as string) ?? ''} onChange={(e) => put({ reason: e.target.value || null })} {...wrong('reason')}>
          <option value="">Choose</option>
          {(Object.keys(R.reasons) as MaintenanceReason[]).map((r) => <option key={r} value={r}>{R.reasons[r].name}</option>)}
        </select>
        {say('reason')}
      </div>
      <fieldset className="picker">
        <legend>When</legend>
        <label className="check"><input type="radio" name={`${id}-when`} checked={!later} onChange={() => put({ when: 'now' })} /> Now</label>
        <label className="check"><input type="radio" name={`${id}-when`} checked={later} onChange={() => put({ when: 'later' })} /> At a time, and people are told ahead</label>
      </fieldset>
      {later ? (
        <div className="field">
          <label htmlFor={`${id}-startsAt`}>Starts <span className="needed">needed</span></label>
          <input id={`${id}-startsAt`} type="datetime-local" value={toBox(ask.startsAt)} onChange={(e) => put({ startsAt: fromBox(e.target.value) })} {...wrong('startsAt')} />
          <p className="muted">Your time, {zone()}. People see it in theirs.</p>
          {say('startsAt')}
        </div>
      ) : null}
      <div className="field">
        <label htmlFor={`${id}-backAt`}>Back about</label>
        <input id={`${id}-backAt`} type="datetime-local" value={toBox(ask.backAt)} onChange={(e) => put({ backAt: fromBox(e.target.value) })} {...wrong('backAt')} />
        <p className="muted">Shown as “about”. When it passes, the page says it is taking a little longer.</p>
        {say('backAt')}
      </div>
      <div className="field">
        <label htmlFor={`${id}-words`}>One more line, if it helps</label>
        <textarea id={`${id}-words`} rows={2} value={ask.words} onChange={(e) => put({ words: e.target.value })} {...wrong('words')} />
        <p className="muted">{[...ask.words].length} of {R.limits.wordsMax}. Shown as you write it.</p>
        {say('words')}
      </div>
      {later ? null : (
        <div className="field">
          <label htmlFor={`${id}-typed`}>Type {R.typed} <span className="needed">needed</span></label>
          <input id={`${id}-typed`} autoComplete="off" autoCapitalize="characters" value={ask.typed} onChange={(e) => put({ typed: e.target.value })} {...wrong('typed')} />
          {say('typed')}
        </div>
      )}
      <Checks checks={shown} seen={ask.seen} onSeen={(seen) => put({ seen })} tried={tried} idOf={(f) => `${id}-${f}`} />
      {refused ? <p role="alert" className="message attention">{refused}</p> : null}
      <button type="submit" className={`button ${later ? 'primary' : 'danger'}`} disabled={busy}>{busy ? 'One moment' : later ? 'Plan it' : 'Close YuhShi now'}</button>
    </form>
  );
}

function Open({ now, desk, send }: { now: Now; desk: Desk; send: Send }) {
  const id = useId();
  const [back, setBack] = useState(toBox(now.backAt));
  const [words, setWords] = useState(now.words ?? '');
  const [seen, setSeen] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const [refused, setRefused] = useState('');
  const [saved, setSaved] = useState('');
  const checks: Check[] = [];
  if (now.on && desk.trouble.length) checks.push({ id: 'trouble', level: 'attention', words: 'Part of YuhShi isn’t working yet.', todo: 'Look at the status page and put it right first, so people don’t come back to a fault.' });
  if (now.on && backState(now, new Date()) === 'longer') checks.push({ id: 'longer', level: 'warning', field: 'backAt', words: 'The time you gave has passed.', todo: 'Open YuhShi, or give a new time below. People read that it is taking a little longer.' });
  const change = async () => {
    const no = await send(`/internal/v1/maintenance/${now.id}`, { did: 'change', backAt: back ? fromBox(back) : null, words }, 'People see the new words now.');
    setRefused(no?.words ?? '');
    setSaved(no ? '' : 'Saved. Pages that are open change by themselves within half a minute.');
  };
  const open = async () => {
    setTried(true);
    if (stops(checks, seen).length) return;
    const no = await send(`/internal/v1/maintenance/${now.id}`, { did: 'open', seen }, now.on ? 'YuhShi is open again.' : 'It is called off.');
    setRefused(no?.words ?? '');
  };
  return (
    <>
      <div className="card review stack" data-part="card">
        <h2>{now.on ? 'Open YuhShi' : 'Call it off'}</h2>
        {now.on ? <p>Look inside first: only YuhShi’s staff can. You are let into the app as you are.</p> : null}
        {now.on ? <div className="row"><a className="button secondary" href="/" target="_blank" rel="noopener">Look at the app</a>{R.scopes[now.scope].site ? <a className="button secondary" href={`https://yuhshi.com/?yuh-inside=${now.door}`} target="_blank" rel="noopener noreferrer">Look at yuhshi.com</a> : null}</div> : null}
        <Checks checks={checks} seen={seen} onSeen={setSeen} tried={tried} idOf={(f) => `${id}-${f}`} />
        <button type="button" className="button primary" onClick={() => void open()}>{now.on ? 'Open YuhShi now' : 'Call it off'}</button>
        {now.on ? <p className="muted">People come back over about {R.asked.spreadSeconds} seconds, so they don’t all arrive at once.</p> : null}
      </div>
      <div className="card review stack" data-part="card">
        <h2>What people read</h2>
        <p>{R.reasons[now.reason].words}</p>
        <div className="field">
          <label htmlFor={`${id}-backAt`}>Back about</label>
          <input id={`${id}-backAt`} type="datetime-local" value={back} onChange={(e) => (setBack(e.target.value), setSaved(''))} />
          <p className="muted">Your time, {zone()}. Leave it empty if you can’t say.</p>
        </div>
        <div className="field">
          <label htmlFor={`${id}-words`}>One more line</label>
          <textarea id={`${id}-words`} rows={2} value={words} maxLength={R.limits.wordsMax} onChange={(e) => (setWords(e.target.value), setSaved(''))} />
        </div>
        {refused ? <p role="alert" className="message attention">{refused}</p> : null}
        {saved ? <p role="status" className="muted">{saved}</p> : null}
        <button type="button" className="button secondary" onClick={() => void change()}>Save</button>
      </div>
    </>
  );
}
