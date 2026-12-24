'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { call } from '../lib/api';

/**
 * Every email YuhShi sends (registers/emails.v1.json; Master Blueprint L39; build session M1): totals for 30 days, how
 * each one looks in each language, light and dark, and a pause for safety. Nobody can send one by hand, and nothing here
 * says who got what.
 */
type Place = { country: string; sent: number; bounced: number; complaint: number };
type Kind = { id: string; area: string; send: 'must' | 'choose'; what: string; kept: boolean; sent: number; waiting: number; out: number; bounced: number; complaint: number; paused: string | null; preview: boolean; places: Place[] };
type Desk = { partner: string; emails: Kind[] };
type Look = { subject: string; html: string; text: string; langs: { code: string; name: string }[] };

const AREAS: Record<string, string> = { account: 'Account and security', 'keep-ups': 'Keep ups and exchanges', money: 'Money (YuhMPay)', orders: 'Orders and bookings', learning: 'Learning', creators: 'Creators', support: 'YuhSupport', safety: 'Safety and Kind Words', business: 'Plans and apps', day: 'YuhShi Day and YuhLetter', legal: 'Legal and policy' };
const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const country = (code: string) => new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code;

export function EmailsView({ announce }: { announce: (words: string) => void }) {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError('');
    const r = await call<Desk>('GET', '/internal/v1/emails');
    if (r.ok) setDesk(r);
    else setError(r.message);
  }, []);
  useEffect(() => void load(), [load]);
  const pause = async (k: Kind) => {
    const r = await call('POST', `/internal/v1/emails/${k.id}/pause`, { on: !k.paused });
    announce(r.ok ? (k.paused ? 'It is sent again. What waited goes out now.' : 'Paused. New ones wait until you switch it back on.') : r.message);
    if (!r.ok) setError(r.message);
    else void load();
  };
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">Emails</h1>
        <p className="muted">Every email YuhShi can send, with totals for the last 30 days. They go out by themselves; nobody can send one by hand. A country shows from 5 emails.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : null}
      {!desk ? (error ? null : <p role="status" className="muted">Loading</p>) : (
        <>
          {desk.partner === 'test' ? <p className="message attention">No email company is connected, so nothing really leaves YuhShi yet.</p> : null}
          {Object.entries(AREAS).map(([area, name]) => {
            const list = desk.emails.filter((k) => k.area === area);
            return list.length ? (
              <section key={area} className="stack" aria-labelledby={`emails-${area}`}>
                <h2 id={`emails-${area}`}>{name}</h2>
                <ul className="cards">
                  {list.map((k) => (
                    <li key={k.id} className="card review stack" data-part="card">
                      <p><strong>{k.what}</strong><span className="muted"> · {k.send === 'must' ? 'Must send' : 'You choose'}</span></p>
                      {k.paused ? <p className="message attention">Paused since {day(k.paused)}. {k.waiting} waiting.</p> : null}
                      {k.kept ? <p className="muted">Sent: {k.sent} · Waiting: {k.waiting} · Not sent: {k.out} · Bounced: {k.bounced} · Marked as junk: {k.complaint}</p> : <p className="muted">Sent at once and not kept, so it has no totals.</p>}
                      {k.places.length ? <p className="muted">{k.places.map((p) => `${country(p.country)}: ${p.sent}${p.bounced ? `, ${p.bounced} bounced` : ''}${p.complaint ? `, ${p.complaint} junk` : ''}`).join(' · ')}</p> : null}
                      <div className="row">
                        {k.preview ? <button type="button" className="button secondary" aria-expanded={open === k.id} onClick={() => setOpen(open === k.id ? null : k.id)}>{open === k.id ? 'Close' : 'See it'}</button> : null}
                        {k.kept ? <button type="button" className="button secondary" onClick={() => void pause(k)}>{k.paused ? 'Send again' : 'Pause for safety'}</button> : null}
                      </div>
                      {open === k.id ? <Preview id={k.id} /> : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null;
          })}
        </>
      )}
    </div>
  );
}

function Preview({ id }: { id: string }) {
  const field = useId();
  const [lang, setLang] = useState('en');
  const [dark, setDark] = useState(false);
  const [look, setLook] = useState<Look | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    void call<Look>('GET', `/internal/v1/emails/${id}/preview?lang=${lang}`).then((r) => (r.ok ? setLook(r) : setError(r.message)));
  }, [id, lang]);
  if (error) return <p className="message attention" role="alert">{error}</p>;
  if (!look) return <p role="status" className="muted">Loading</p>;
  // The same page a dark email app makes of it, shown whatever this computer uses.
  const html = look.html.replace('(prefers-color-scheme:dark)', dark ? 'all' : 'not all');
  return (
    <div className="stack">
      <div className="row">
        <div className="field">
          <label htmlFor={field}>Language</label>
          <select id={field} value={lang} onChange={(e) => setLang(e.target.value)}>{look.langs.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
        </div>
        <button type="button" className="button secondary" aria-pressed={dark} onClick={() => setDark(!dark)}>{dark ? 'Show it light' : 'Show it dark'}</button>
      </div>
      <iframe title={`Preview: ${look.subject}`} sandbox="" srcDoc={html} style={{ width: '100%', height: '40rem', border: 0, borderRadius: 'var(--yh-card-radius)' }} />
    </div>
  );
}
