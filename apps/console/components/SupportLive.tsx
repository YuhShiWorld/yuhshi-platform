'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { support as S } from '@yuhshi/registers/support';
import { call } from '../lib/api';
import { aboutName, keyName, serviceIds, type Names } from './SupportRouting';
import { Go } from './Go';

/**
 * YuhLive Support on the desk (owner approved, 2026-12-24; registers/support.v1.json assigning): I say whether I'm here,
 * a chat rings for me for 45 seconds, and I can pass it on, ask a specialist or move it up. Never a score or a total of
 * anyone.
 */
const A = S.assigning;
export type About = { fact: string; about: string };
type Status = 'here' | 'finishing' | 'break' | 'away';
type Offer = { id: string; purpose: 'helper' | 'specialist' | 'senior'; team: string; topic: string; service?: string | null; area?: string | null; item?: { title: string } | null; country?: string | null; fast?: boolean; lang: string; urgent: boolean; signedIn: boolean; from: string | null; speaks: boolean; again: boolean; waited: number; left: number; note: string | null; assist: About | null; tried: About[] };
type Chat = { id: string; number: string; topic: string; service?: string | null; area?: string | null; urgent: boolean; unread: boolean; mine: boolean };
export type Helper = { id: string; you: boolean; name: string | null; status: Status; load: number; max: number; langs: string[]; teams: string[]; lead: boolean };
type Waiting = { id: string; number: string; topic: string; service?: string | null; area?: string | null; fast?: boolean; team: string; lang: string; purpose: string; urgent: boolean; waited: number; close: boolean };
export type LiveDesk = { me: { name: string | null; langs: string[]; teams: string[]; services?: string[]; places?: string[]; lead: boolean; max: number; status: Status; resting: boolean }; offers: Offer[]; chats: Chat[]; helpers: Helper[]; known: string[]; lead: { waiting: Waiting[]; faults: Array<{ topic: string; n: number }> } | null };

export const TEAMS: Record<string, string> = { accessibility: 'Accessibility', account: 'Account', any: 'Anyone', calls: 'Calls', cart: 'YuhCart', learning: 'Learning', market: 'YuhMarket', payments: 'Payments', privacy: 'Privacy', safety: 'Safety', videos: 'Videos' };
const STATUS: Record<Status, string> = { here: 'Here', finishing: 'Finishing', break: 'On a break', away: 'Away' };
const HINT: Record<Status, string> = { here: 'New chats ring for you. Keep this page open.', finishing: 'You finish your chats; no new ones ring for you.', break: 'No new chats until you’re back. Your chats stay yours.', away: 'Nothing rings for you. If nobody is here, people are told so honestly.' };
const PURPOSE = { helper: 'New chat', specialist: 'A helper asks a specialist to join', senior: 'Needs a senior helper' };
const language = (code: string) => new Intl.DisplayNames('en', { type: 'language' }).of(code) ?? code;
const country = (code: string) => new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code;
const minutes = (m: number) => (m < 1 ? 'just now' : m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`);

/** Asked every few seconds while the desk is open; asking is also how YuhShi knows I'm here. */
export function useLiveDesk(): { desk: LiveDesk | null; again: () => Promise<void> } {
  const [desk, setDesk] = useState<LiveDesk | null>(null);
  const again = useCallback(async () => {
    const r = await call<LiveDesk>('GET', '/internal/v1/support/live');
    if (r.ok && r.me) setDesk(r);
  }, []);
  useEffect(() => {
    void again();
    // Also behind another tab: a chat must be able to ring there.
    const t = setInterval(() => void again(), S.live.lookEverySeconds * 1000);
    return () => clearInterval(t);
  }, [again]);
  return { desk, again };
}

/** Two soft notes when a chat rings. The browser allows sound after the first press on this page. */
function ring() {
  try {
    const audio = new AudioContext();
    [660, 880].forEach((hz, i) => {
      const tone = audio.createOscillator();
      const level = audio.createGain();
      tone.frequency.value = hz;
      level.gain.setValueAtTime(0.0001, audio.currentTime + i * 0.18);
      level.gain.exponentialRampToValueAtTime(0.12, audio.currentTime + i * 0.18 + 0.02);
      level.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + i * 0.18 + 0.3);
      tone.connect(level).connect(audio.destination);
      tone.start(audio.currentTime + i * 0.18);
      tone.stop(audio.currentTime + i * 0.18 + 0.32);
    });
    setTimeout(() => void audio.close(), 900);
  } catch {
    // No sound here: the card and the page's title still say it.
  }
}

export function LivePanel({ desk, again, announce, topics, names, brief, onOpen }: { /** A chat is open: only what rings and my other chats stand above it. */ brief: boolean; desk: LiveDesk; again: () => Promise<void>; announce: (words: string) => void; topics: Record<string, string>; names: Names | null; onOpen: (id: string) => void }) {
  const field = useId();
  const { me } = desk;
  const [name, setName] = useState(me.name ?? '');
  const [langs, setLangs] = useState(me.langs.join(', '));
  const [services, setServices] = useState(me.services ?? []);
  const [places, setPlaces] = useState((me.places ?? []).join(', '));
  const [max, setMax] = useState(String(me.max));
  const [edit, setEdit] = useState(!me.name);
  const [error, setError] = useState('');
  const save = async (body: object, said: string) => {
    const r = await call('POST', '/internal/v1/support/me', body);
    setError(r.ok ? '' : r.message);
    announce(r.ok ? said : r.message);
    if (r.ok) await again();
    return r.ok;
  };
  // A new chat rings once, and stands in the page's title while it waits.
  const heard = useRef('');
  const key = desk.offers.map((o) => `${o.id}${o.purpose}`).join();
  useEffect(() => {
    if (key && key !== heard.current) {
      ring();
      announce(`${PURPOSE[desk.offers[0]!.purpose]}: ${aboutName(names, topics, desk.offers[0]!)}. ${desk.offers[0]!.left} seconds to accept.`);
    }
    heard.current = key;
    if (!key) return;
    const title = document.title;
    document.title = `New chat · ${title}`;
    return () => void (document.title = title);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const answer = async (o: Offer, what: 'accept' | 'skip') => {
    const r = await call('POST', `/internal/v1/support/${o.id}/${what}`, {});
    setError(r.ok ? '' : r.message);
    announce(r.ok ? (what === 'accept' ? 'You joined. They see your name.' : 'It goes to someone else.') : r.message);
    await again();
    if (r.ok && what === 'accept') onOpen(o.id);
  };
  return (
    <>
      {desk.offers.map((o) => (
        <section key={`${o.id}${o.purpose}`} className="card review stack-sm" data-part="card" aria-label={PURPOSE[o.purpose]} style={{ borderColor: 'var(--yh-selected-edge)' }}>
          <h2>{PURPOSE[o.purpose]}</h2>
          {o.urgent ? <p><span className="state attention">Someone may be in danger</span></p> : null}
          <p><strong>{aboutName(names, topics, o)}</strong> · {TEAMS[o.team] ?? o.team} team · waiting {minutes(o.waited)}</p>
          <p className="muted">{language(o.lang)}{o.speaks ? ', which you speak' : ''}{o.country ? ` · ${country(o.country)}` : ''}{o.again ? ' · You helped them in the last 7 days' : ''}{o.signedIn ? '' : ' · Not signed in'}</p>
          {o.item ? <p dir="auto">About: {o.item.title}</p> : null}
          {o.fast && !o.urgent ? <p><span className="state">Before ordinary ones</span></p> : null}
          {o.note ? <p className="message" dir="auto"><strong>{o.from ?? 'The last helper'}:</strong> {o.note}</p> : null}
          <AssistSays assist={o.assist} tried={o.tried} />
          <progress max={A.acceptSeconds} value={o.left} aria-label="Time left to accept" style={{ inlineSize: '100%', accentColor: 'var(--yh-spirit)' }} />
          <p className="muted">{o.left} seconds, then it goes to the next helper.</p>
          <div className="row">
            <button type="button" className="button primary" onClick={() => void answer(o, 'accept')}>Accept</button>
            <button type="button" className="button secondary" onClick={() => void answer(o, 'skip')}>Someone else</button>
          </div>
        </section>
      ))}
      {brief ? null : <section className="card review stack-sm" data-part="card" aria-labelledby={`${field}-me`}>
        <h2 id={`${field}-me`}>You are {me.resting && me.status === 'here' ? 'resting for a few minutes' : STATUS[me.status].toLowerCase()}</h2>
        <p className="muted">{me.resting && me.status === 'here' ? 'A short pause after a chat about danger. New chats ring again by themselves.' : HINT[me.status]}</p>
        <div className="row" role="group" aria-label="Your state">
          {(A.statuses as Status[]).map((s) => <button key={s} type="button" className={`button ${s === me.status ? 'primary' : 'secondary'}`} aria-pressed={s === me.status} onClick={() => void save({ status: s }, `You are ${STATUS[s].toLowerCase()}.`)}>{STATUS[s]}</button>)}
        </div>
        {error ? <p className="message attention" role="alert">{error}</p> : null}
        {edit ? (
          <form className="stack-sm" onSubmit={async (e) => {
            e.preventDefault();
            if (await save({ name, max: Number(max), langs: langs.split(/[\s,]+/).map((l) => l.toLowerCase()).filter(Boolean), services, places: places.split(/[\s,]+/).map((l) => l.toUpperCase()).filter(Boolean) }, 'Saved.')) setEdit(false);
          }}>
            <div className="field">
              <label htmlFor={`${field}-name`}>The name people see</label>
              <input id={`${field}-name`} value={name} maxLength={S.changes.name.maxChars} autoComplete="off" required aria-describedby={`${field}-name-hint`} onChange={(e) => setName(e.target.value)} />
              <p id={`${field}-name-hint`} className="muted">Your first name, or a work name. Never a surname. Beside it they see the YuhShi emblem, not your picture.</p>
            </div>
            <div className="field">
              <label htmlFor={`${field}-langs`}>Languages you can help in</label>
              <input id={`${field}-langs`} value={langs} autoComplete="off" aria-describedby={`${field}-langs-hint`} onChange={(e) => setLangs(e.target.value)} />
              <p id={`${field}-langs-hint`} className="muted">Language codes with commas between them: en, fr, ar.</p>
            </div>
            {names ? (
              <details>
                <summary style={{ marginBottom: 'var(--yh-space-sm)' }}>Services you know well{services.length ? ` (${services.length})` : ''}</summary>
                <div className="row" role="group" aria-label="Services you know well">
                  {serviceIds(names).map((id) => <button key={id} type="button" className={`button ${services.includes(id) ? 'primary' : 'secondary'}`} aria-pressed={services.includes(id)} onClick={() => setServices((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))}>{names.services[id]}</button>)}
                </div>
              </details>
            ) : null}
            <div className="field">
              <label htmlFor={`${field}-places`}>Countries you know well</label>
              <input id={`${field}-places`} value={places} autoComplete="off" aria-describedby={`${field}-places-hint`} onChange={(e) => setPlaces(e.target.value)} />
              <p id={`${field}-places-hint`} className="muted">Country codes with commas between them: CM, NG, GH. It only helps find who knows a place: nobody waits longer or shorter because of their country.</p>
            </div>
            <div className="field">
              <label htmlFor={`${field}-max`}>Chats at once</label>
              <select id={`${field}-max`} value={max} onChange={(e) => setMax(e.target.value)}>{Array.from({ length: A.maxChats }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
            </div>
            <div className="row"><button type="submit" className="button primary">Save</button>{me.name ? <button type="button" className="button secondary" onClick={() => setEdit(false)}>Cancel</button> : null}</div>
          </form>
        ) : (
          <>
            <p className="muted">People see <strong>{me.name}</strong> · {me.langs.map(language).join(', ')} · up to {me.max} at once · {me.lead ? 'Lead, every team' : me.teams.length ? me.teams.map((t) => TEAMS[t]).join(', ') : 'Every team except account, payments and privacy'}{me.services?.length && names ? ` · knows ${me.services.map((x) => names.services[x]).join(', ')}` : ''}{me.places?.length ? ` · ${me.places.map(country).join(', ')}` : ''}</p>
            <div><button type="button" className="button secondary" onClick={() => setEdit(true)}>Change</button></div>
          </>
        )}
      </section>}
      {desk.chats.length > (brief ? 1 : 0) ? (
        <section className="card review stack-sm" data-part="card" aria-labelledby={`${field}-chats`}>
          <h2 id={`${field}-chats`}>Your chats now</h2>
          <div className="row">{desk.chats.map((c) => <button key={c.id} type="button" className={`button ${c.unread ? 'primary' : 'secondary'}`} onClick={() => onOpen(c.id)}>{`${aboutName(names, topics, c)} · ${c.number}${c.unread ? ' · New message' : ''}`}</button>)}</div>
        </section>
      ) : null}
      {brief ? null : <Here desk={desk} again={again} announce={announce} />}
      {desk.lead && !brief ? <Lead desk={desk} again={again} announce={announce} topics={topics} names={names} onOpen={onOpen} /> : null}
    </>
  );
}

/** What YuhAssist reads in their words: always marked as a machine's, and never more than a question of the Help centre. */
export function AssistSays({ assist, tried }: { assist: About | null; tried: About[] }) {
  if (!assist && !tried.length) return null;
  return (
    <div className="stack-sm">
      {assist ? <p className="muted"><strong>YuhAssist, not a person:</strong> this seems to be about “{assist.about}”.</p> : null}
      {tried.length ? <p className="muted"><strong>Didn’t help them already:</strong> {tried.map((t) => t.about).join(', ')}. Don’t send it again.</p> : null}
    </div>
  );
}

/** Who is here, and for a lead the teams. Only what is needed to work together: no totals of anyone. */
function Here({ desk, again, announce }: { desk: LiveDesk; again: () => Promise<void>; announce: (words: string) => void }) {
  const field = useId();
  const [open, setOpen] = useState<string | null>(null);
  const change = async (h: Helper, body: object, said: string) => {
    const r = await call('POST', `/internal/v1/support/helpers/${h.id}`, body);
    announce(r.ok ? said : r.message);
    await again();
  };
  const here = desk.helpers.filter((h) => h.status !== 'away');
  const list = desk.me.lead ? desk.helpers : here;
  return (
    <section className="card review stack-sm" data-part="card" aria-labelledby={`${field}-here`}>
      <h2 id={`${field}-here`}>Here now</h2>
      {here.length ? null : <p className="muted">Nobody is here. People are told so, and their messages are kept.</p>}
      <ul className="stack-sm" role="list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {list.map((h) => (
          <li key={h.id} className="stack-sm">
            <p><strong>{h.name ?? 'No name yet'}{h.you ? ' (you)' : ''}</strong> <span className="muted">· {STATUS[h.status]}{h.status === 'away' ? '' : ` · ${h.load} of ${h.max} chats`} · {h.lead ? 'Lead' : h.teams.length ? h.teams.map((t) => TEAMS[t]).join(', ') : 'General'}</span></p>
            {desk.me.lead ? (
              open === h.id ? (
                <div className="stack-sm">
                  <div className="row" role="group" aria-label={`${h.name ?? 'This helper'}’s teams`}>
                    {A.teams.map((t) => <button key={t} type="button" className={`button ${h.teams.includes(t) ? 'primary' : 'secondary'}`} aria-pressed={h.teams.includes(t)} onClick={() => void change(h, { teams: h.teams.includes(t) ? h.teams.filter((x) => x !== t) : [...h.teams, t] }, 'Saved.')}>{TEAMS[t]}</button>)}
                  </div>
                  <div className="row">
                    <button type="button" className="button secondary" aria-pressed={h.lead} onClick={() => void change(h, { lead: !h.lead }, 'Saved.')}>{h.lead ? 'Stop being a lead' : 'Make a lead'}</button>
                    <button type="button" className="button secondary" onClick={() => setOpen(null)}>Done</button>
                  </div>
                </div>
              ) : <div><button type="button" className="button quiet" onClick={() => setOpen(h.id)} aria-label={`Set the teams of ${h.name ?? 'this helper'}`}>Teams</button></div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** For leads: who waits, what is close to its time, and one honest line when many meet the same fault. */
function Lead({ desk, again, announce, topics, names, onOpen }: { desk: LiveDesk; again: () => Promise<void>; announce: (words: string) => void; topics: Record<string, string>; names: Names | null; onOpen: (id: string) => void }) {
  const field = useId();
  const { waiting, faults } = desk.lead!;
  const show = [...new Set([...faults.map((f) => f.topic), ...desk.known])];
  const known = async (topic: string, on: boolean) => {
    const r = await call('POST', '/internal/v1/support/known', { topic, on });
    announce(r.ok ? (on ? 'Everyone waiting about it sees the line now.' : 'The line is gone.') : r.message);
    await again();
  };
  return (
    <section className="card review stack-sm" data-part="card" aria-labelledby={`${field}-lead`}>
      <h2 id={`${field}-lead`}>For leads</h2>
      {show.map((t) => (
        <div key={t} className="message attention stack-sm">
          <p>{faults.some((f) => f.topic === t) ? <><strong>It may be a fault.</strong> {faults.find((f) => f.topic === t)!.n} people wrote about {keyName(names, topics, t)} in the last hour.</> : <><strong>{keyName(names, topics, t)}:</strong> people see the line below.</>}</p>
          <p className="muted">“We know about this and are working on it.”</p>
          <div><button type="button" className="button secondary" aria-pressed={desk.known.includes(t)} onClick={() => void known(t, !desk.known.includes(t))}>{desk.known.includes(t) ? 'Take the line away' : 'Show this line to everyone waiting'}</button></div>
        </div>
      ))}
      {waiting.length ? (
        <ul className="stack-sm" role="list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {waiting.map((w) => (
            <li key={`${w.id}${w.purpose}`} className="stack-sm">
              <p><strong>{aboutName(names, topics, w)}</strong> <span className="muted">· {w.number} · {TEAMS[w.team] ?? w.team} · {language(w.lang)} · waiting {minutes(w.waited)}</span></p>
              {w.urgent || w.close ? <p>{w.urgent ? <span className="state attention">Someone may be in danger</span> : null} {w.close ? <span className="state attention">Close to its time</span> : null}</p> : null}
              <div><button type="button" className="button secondary" onClick={() => onOpen(w.id)} aria-label={`Open ${w.number} to answer or move it`}>Open</button></div>
            </li>
          ))}
        </ul>
      ) : <p className="muted">Nobody is waiting.</p>}
    </section>
  );
}

/** Pass on, ask a specialist or move up: always with a note, so the person never has to explain again. */
export function PassOn({ id, helpers, guess, inChat, step }: { id: string; helpers: Helper[]; guess: string | null; inChat: boolean; step: (path: string, body: object, said: string) => Promise<boolean> }) {
  const field = useId();
  const [what, setWhat] = useState<'pass' | 'specialist' | 'senior' | null>(null);
  const [to, setTo] = useState('');
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const open = (x: typeof what) => {
    setWhat(x === what ? null : x);
    setTo(guess ? `team:${guess}` : '');
  };
  const names = { pass: 'Pass on', specialist: 'Ask a specialist', senior: 'Move up' };
  const others = helpers.filter((h) => !h.you && h.status === 'here');
  return (
    <div className="stack-sm" id={`${field}-${id}`}>
      <div className="row" role="group" aria-label="Get someone else for this chat">
        {(inChat ? (['pass', 'specialist', 'senior'] as const) : (['pass'] as const)).map((x) => <button key={x} type="button" className="button secondary" aria-expanded={what === x} onClick={() => open(x)}>{names[x]}</button>)}
      </div>
      {what ? (
        <form className="stack-sm" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const [kind, value] = to.split(':');
          const place = kind === 'to' ? { to: value } : value ? { team: value } : {};
          const ok = await (what === 'pass' ? step('/pass', { ...place, words }, 'Passed on. You stay until someone accepts.') : step('/ask', { purpose: what, ...place, words }, 'Asked. You stay in the chat.'));
          setBusy(false);
          if (ok) {
            setWhat(null);
            setWords('');
          }
        }}>
          {what === 'senior' ? null : (
            <div className="field">
              <label htmlFor={`${field}-to`}>{what === 'pass' ? 'To whom' : 'From which team'}</label>
              <select id={`${field}-to`} value={to} required onChange={(e) => setTo(e.target.value)} aria-describedby={guess ? `${field}-guess` : undefined}>
                <option value="">Choose</option>
                <optgroup label="Teams">{A.teams.map((t) => <option key={t} value={`team:${t}`}>{TEAMS[t]}</option>)}</optgroup>
                {what === 'pass' && others.length ? <optgroup label="People here now">{others.map((h) => <option key={h.id} value={`to:${h.id}`}>{h.name}</option>)}</optgroup> : null}
              </select>
              {guess ? <p id={`${field}-guess`} className="muted">YuhAssist suggests {TEAMS[guess]}. Change it if it’s wrong.</p> : null}
            </div>
          )}
          <div className="field">
            <label htmlFor={`${field}-why`}>Note for the next helper</label>
            <textarea id={`${field}-why`} rows={2} maxLength={S.desk.notes.maxChars} required value={words} onChange={(e) => setWords(e.target.value)} aria-describedby={`${field}-why-hint`} />
            <p id={`${field}-why-hint`} className="muted">Needed, so the person doesn’t have to explain again. They don’t see it in the chat; it is part of Download my data.</p>
          </div>
          <div className="row"><Go busy={busy} needs={[[!!words.trim(), 'Write a short note first. Only staff see it.', `${field}-why`]]} type="submit">{names[what]}</Go><button type="button" className="button secondary" onClick={() => setWhat(null)}>Cancel</button></div>
        </form>
      ) : null}
    </div>
  );
}

export type Line = { id: string; kind: string; name: string | null; to: string | null; team: string | null; at: string };
/** The same changes as the person sees, with a little more for staff. */
export function lineWords(e: Line, names: Names | null, topics: Record<string, string>): string {
  const n = e.name ?? 'YuhSupport';
  if (e.kind === 'sorted' || e.kind === 'sortedYou') return `${e.kind === 'sorted' ? `${n} changed what it’s about` : 'They changed what it’s about'}: ${keyName(names, topics, e.team ?? 'other')}`;
  const team = e.team ? ` (${TEAMS[e.team] ?? e.team})` : '';
  const words: Record<string, string> = {
    looking: 'Finding a helper', queue: 'Waiting behind others', next: 'Next in line', joined: `${n} joined`, fresh: `${n} joined`, passing: `${n} is passing this on${team}`, moved: `${n} passed this to ${e.to ?? 'YuhSupport'}${team}`, specialist: `${n} joined as a specialist`, senior: `${n} joined as a senior helper`,
    lost: `${n} lost connection`, left: `${n} left`, out: `${n} left`, stays: `${n} left; ${e.to ?? 'YuhSupport'} stays`, other: `They asked for someone else instead of ${n}`, leftQueue: 'They left the queue', nobody: 'Nobody was here', both: 'Translated both ways', quiet: 'Gone quiet; still open', reopened: 'They reopened it', closedBy: `${n} closed it`, closedYou: 'They closed it', unkind: `${n} ended the live chat because of hurtful words`, hurt: 'Hurtful words',
    assistTried: 'YuhAssist’s answer didn’t help them', assistSolved: 'YuhAssist’s answer solved it',
  };
  return words[e.kind] ?? e.kind;
}
