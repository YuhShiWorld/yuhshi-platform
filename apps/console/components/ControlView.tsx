'use client';

import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { control as R } from '@yuhshi/registers/control';
import { findMatches } from '@yuhshi/registers/find';
import { call } from '../lib/api';
import { countryName } from '../lib/model';
import { ALL_COUNTRIES } from '../lib/places';
import { iconSvg } from '@yuhshi/icons';
import c from './control.module.css';

const chevron = iconSvg('forward').replace(/ role="img" aria-label="[^"]*"/, '').replace(/<title>.*?<\/title>/, '');

/**
 * Growth, what people do, safety, money, and what each country's Free members cost (registers/control.v1.json). Totals
 * only, worked out by the server. Staff write in real prices, budgets and bills here; every change says who and why.
 */
type Costs = Record<string, number>;
type Country = { country: string; people: number; free: number; joined: number; incomeMinor: number; costs: Costs; usd: number; each: number; budget: number; budgetEach: number; own: boolean; state: 'fine' | 'near' | 'over'; step: number };
type Loaded = {
  month: string; isNow: boolean; day: number; days: number; test: boolean;
  growth: { days: Array<{ day: string; joined: number; here: number }>; joined: number; checked: number; invited: number; people: number; left: number; back: { of: number; share: number } | null };
  use: Record<'started' | 'finished' | 'nobodyFound' | 'stopped' | 'calls' | 'rooms' | 'pubs' | 'videos', number>;
  safety: Record<'urgent' | 'waiting' | 'urgentHours' | 'appeals' | 'videos' | 'late' | 'help' | 'reports' | 'decided' | 'inADay' | 'appealsDecided' | 'changed', number>;
  money: { minor: number; byKind: Array<{ kind: string; minor: number }>; bills: Array<{ id: string; name: string; usdMinor: number }>; billsMinor: number };
  costs: { prices: Array<{ id: string; usd: number; from: string; set: boolean }>; freeUsd: number; paidUsd: number; sharedUsd: number; freePeople: number; byThing: Array<{ id: string; usd: number }>; budgetEach: number; countries: Country[]; few: { countries: number; people: number; usd: number } | null };
  steps: Array<{ what: 'price' | 'budget' | 'bill' | 'bill-out'; about: string; usd: number; note: string | null; by: string | null; at: string }>;
};
const KIND: Record<string, string> = {
  plan: 'YuhPass', org: 'YuhOrg', hours: 'YuhAddon YuhPub Hours', storage: 'YuhAddon Storage', 'gift-pass': 'YuhAddon Gift Pass', 'event-extras': 'YuhAddon Event Extras', gift: 'YuhGifts', listing: 'YuhMarket', app: 'YuhStore', work: 'YuhWork',
  course: 'YuhShi Courses', ticket: 'Tickets', ads: 'YuhAds', campaign: 'YuhCampaign', survey: 'YuhSurvey', trends: 'YuhInsights Trends', dev: 'YuhDev',
};
const STATE = { fine: ['good', 'Inside its budget'], near: ['attention', 'Close to its budget'], over: ['attention', 'Over its budget'] } as const;
const n = (x: number) => Math.round(x).toLocaleString('en-GB');
const pct = (x: number, of: number) => (of ? `${Math.round((x / of) * 100)}%` : 'None yet');
/** Small sums keep the digits that matter: US$0.048, never US$0.05. */
const usd = (x: number) => `US$${x !== 0 && Math.abs(x) < 1 ? x.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : x.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const money = (minor: number) => (Math.abs(minor) < 100 && minor ? `US$${(minor / 100).toFixed(2)}` : usd(minor / 100));
const people = (x: number) => `${n(x)} ${x === 1 ? 'person' : 'people'}`;
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayName = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const thing = (id: string) => R.things.find((t) => t.id === id)!;
const placeName = (p: string) => (p === '*' ? 'every country' : countryName(p));
const waited = (h: number) => (h < 1 ? 'less than an hour' : h < 48 ? `${h} ${h === 1 ? 'hour' : 'hours'}` : `${Math.floor(h / 24)} days`);
function months(): string[] {
  const now = new Date();
  return Array.from({ length: 13 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
}

export function ControlView({ announce }: { announce: (words: string) => void }) {
  const uid = useId();
  const [data, setData] = useState<Loaded | null>(null);
  const [month, setMonth] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const load = useCallback(async (m: string) => {
    setError('');
    const r = await call<Loaded>('GET', `/internal/v1/control${m ? `?month=${m}` : ''}`);
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load(month);
  }, [load, month]);
  const send: Send = async (method, path, body, done) => {
    const r = await call<Loaded>(method, `/internal/v1/control/${path}`, method === 'POST' ? { ...body, month: data?.month } : undefined);
    if (!r.ok) return r.message;
    setData(r);
    announce(done);
    return '';
  };
  const all = months();
  return (
    <div className="stack">
      <div className="intro">
        <h1 className={c.title}>YuhControl</h1>
        <p className="muted">How YuhShi is growing, how safe it is, and what it costs. Totals only: nobody can be recognised here, and countries with fewer than {R.few} people are shown together.</p>
      </div>
      <div className="card review" data-part="card">
        <div className="field">
          <label htmlFor={`${uid}-m`}>Month</label>
          <select id={`${uid}-m`} value={month || all[0]} onChange={(e) => setMonth(e.target.value === all[0] ? '' : e.target.value)}>
            {all.map((m) => (
              <option key={m} value={m}>
                {new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}
              </option>
            ))}
          </select>
        </div>
        {data ? <p className="muted">{`${data.isNow ? `Day ${data.day} of ${data.days}. ` : ''}Days are UTC.${data.test ? ' This is the test system: its people and money aren’t real.' : ''}`}</p> : null}
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load(month)}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <p role="status" className="muted">
          Loading
        </p>
      ) : (
        <>
          {data.isNow ? <NeedsYou d={data} /> : null}
          <Growth d={data} />
          <Safety d={data} />
          <Money key={`m-${data.month}`} d={data} send={send} />
          <FreeCosts d={data} send={send} />
          <section className="stack" aria-label="By country">
            <div>
              <h2>By country</h2>
              <p className="muted">What Free members cost, the most first.</p>
            </div>
            {data.costs.countries.length ? (
              <>
                <div className="field">
                  <label htmlFor={`${uid}-q`}>Find a country</label>
                  <input id={`${uid}-q`} type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
                </div>
                <Countries d={data} query={query} send={send} />
              </>
            ) : (
              <p className="empty muted">No country has {R.few} people yet this month.</p>
            )}
            {data.costs.few ? <p className="muted">{`${data.costs.few.countries} more ${data.costs.few.countries === 1 ? 'country' : 'countries'} with fewer than ${R.few} people each: ${people(data.costs.few.people)}, ${usd(data.costs.few.usd)} together.`}</p> : null}
          </section>
          {data.steps.length ? (
            <section className="card review" data-part="card" aria-label="What was changed">
              <details>
                <summary>What was changed</summary>
                <ul>
                  {data.steps.map((s, i) => (
                    <li key={i}>
                      {s.what === 'price' ? `${thing(s.about).name}: ${usd(s.usd)} for each ${thing(s.about).unit}` : s.what === 'budget' ? `Budget for ${placeName(s.about)}: ${usd(s.usd)} a person` : <><span dir="auto">{s.about}</span>{`: bill of ${usd(s.usd)} ${s.what === 'bill' ? 'written in' : 'taken out'}`}</>}
                      {s.by ? <span dir="auto">{`, ${s.by}`}</span> : null}
                      <span className="muted">{`, ${when(s.at)}`}</span>
                      {s.note ? <p dir="auto">{s.note}</p> : null}
                    </li>
                  ))}
                </ul>
              </details>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

type Send = (method: 'POST' | 'DELETE', path: string, body: object, done: string) => Promise<string>;

function Part({ title, about, children }: { title: string; about?: string; children: ReactNode }) {
  return (
    <section className="card review stack" data-part="card" aria-label={title}>
      <div>
        <h2>{title}</h2>
        {about ? <p className="muted">{about}</p> : null}
      </div>
      {children}
    </section>
  );
}
function Tiles({ items }: { items: Array<[string, string, string?]> }) {
  return (
    <dl className={c.tiles}>
      {items.map(([what, value, under]) => (
        <div key={what}>
          <dt>{what}</dt>
          <dd>{value}</dd>
          {under ? <dd className={c.under}>{under}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

function NeedsYou({ d }: { d: Loaded }) {
  const s = d.safety;
  const over = d.costs.countries.filter((x) => x.state === 'over');
  const near = d.costs.countries.filter((x) => x.state === 'near');
  const names = (l: Country[]) => l.slice(0, 5).map((x) => countryName(x.country)).join(', ') + (l.length > 5 ? ` and ${l.length - 5} more` : '');
  const all = [
    s.urgent ? `${n(s.urgent)} urgent ${s.urgent === 1 ? 'report is' : 'reports are'} open. The oldest has waited ${waited(s.urgentHours)}.` : '',
    s.help ? `${n(s.help)} urgent ${s.help === 1 ? 'person waits' : 'people wait'} in YuhSupport.` : '',
    s.late ? `${n(s.late)} ${s.late === 1 ? 'case is' : 'cases are'} past the day the law or YuhShi promised.` : '',
    over.length ? `Over budget: ${names(over)}. New cloud translations are fewer there until the month ends.` : '',
    near.length ? `Close to their budget: ${names(near)}.` : '',
  ].filter(Boolean);
  return all.length ? (
    <section className="message attention stack-sm" aria-label="Needs you">
      <h2>Needs you</h2>
      <ul>
        {all.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </section>
  ) : (
    <p className="message good">Nothing needs you. No urgent report is open and every country is inside its budget.</p>
  );
}

function Days({ title, days, of }: { title: string; days: Loaded['growth']['days']; of: 'joined' | 'here' }) {
  const most = Math.max(1, ...days.map((x) => x[of]));
  const best = days.find((x) => x[of] === most);
  if (!best)
    return (
      <p>
        <strong>{title}</strong>
        <span className="muted">. None yet</span>
      </p>
    );
  return (
    <figure className={c.chart}>
      <figcaption>
        <strong>{title}</strong>
        <span className="muted">{`. Most: ${n(most)} on ${dayName(best.day)}`}</span>
      </figcaption>
      <div className={c.bars} aria-hidden="true">
        {days.map((x) => (
          <div key={x.day} className={c.bar} title={`${dayName(x.day)}: ${n(x[of])}`}>
            <span style={{ blockSize: x[of] ? `max(2px, ${(x[of] / most) * 100}%)` : 0 }} />
          </div>
        ))}
      </div>
      <div className={c.ends} aria-hidden="true">
        <span>{days[0] ? dayName(days[0].day) : ''}</span>
        <span>{days.length > 1 ? dayName(days[days.length - 1]!.day) : ''}</span>
      </div>
    </figure>
  );
}

function Growth({ d }: { d: Loaded }) {
  const g = d.growth;
  const u = d.use;
  const mean = g.days.reduce((a, x) => a + x.here, 0) / Math.max(1, g.days.length);
  return (
    <Part title="Growth">
      <Tiles
        items={[
          ['People who used YuhShi', n(g.people), `About ${n(mean)} a day`],
          ['New people', n(g.joined), `${n(g.invited)} came by an invitation`],
          ['Passed the age check', n(g.checked)],
          ...(g.back ? [['Still here after four weeks', `${Math.round(g.back.share * 100)}%`, `Of ${people(g.back.of)} who joined 4 to 8 weeks ago`] as [string, string, string]] : []),
          ['Deleted their account', n(g.left)],
        ]}
      />
      <Days title="People a day" days={g.days} of="here" />
      <Days title="New people a day" days={g.days} of="joined" />
      <details hidden={!g.people && !g.joined}>
        <summary>The same as a table</summary>
        <table className={c.table}>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">People</th>
              <th scope="col">New</th>
            </tr>
          </thead>
          <tbody>
            {g.days.map((x) => (
              <tr key={x.day}>
                <th scope="row">{dayName(x.day)}</th>
                <td>{n(x.here)}</td>
                <td>{n(x.joined)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <h3>What people did</h3>
      <Tiles
        items={[
          ['YuhShis started', n(u.started), `${n(u.finished)} finished so far`],
          ['Nobody was found', n(u.nobodyFound), u.started ? `${pct(u.nobodyFound, u.started)} of those started` : undefined],
          ['Stopped on the way', n(u.stopped), u.started ? `${pct(u.stopped, u.started)} of those started` : undefined],
          ['Calls between two', n(u.calls), 'YuhHop and YuhGo'],
          ['Group calls', n(u.rooms), 'G-YuhGo'],
          ['YuhPubs', n(u.pubs)],
          ['Videos posted', n(u.videos)],
        ]}
      />
    </Part>
  );
}

function Safety({ d }: { d: Loaded }) {
  const s = d.safety;
  return (
    <Part title="Safety" about="What is waiting is now, whichever month is shown.">
      <Tiles
        items={[
          ['Urgent reports open', n(s.urgent), s.urgent ? `The oldest has waited ${waited(s.urgentHours)}` : undefined],
          ['Other reports open', n(s.waiting)],
          ['Videos waiting for a person', n(s.videos)],
          ['Appeals open', n(s.appeals)],
          ['Cases past their day', n(s.late)],
        ]}
      />
      <h3>{`In ${monthName(d.month)}`}</h3>
      <Tiles
        items={[
          ['Reports made', n(s.reports), d.growth.people ? `${((s.reports / d.growth.people) * 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 })} for every 1,000 people` : undefined],
          ['Decided within a day', pct(s.inADay, s.decided), `${n(s.decided)} decided`],
          ['Appeals that changed a decision', pct(s.changed, s.appealsDecided), `${n(s.appealsDecided)} appeals decided`],
        ]}
      />
    </Part>
  );
}

function Money({ d, send }: { d: Loaded; send: Send }) {
  const uid = useId();
  const m = d.money;
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (method: 'POST' | 'DELETE', path: string, body: object, done: string) => {
    setBusy(true);
    const p = await send(method, path, body, done);
    setBusy(false);
    setProblem(p);
    return !p;
  };
  const add = async () => {
    if (await go('POST', 'bills', { name, usd: numberOf(amount) }, 'The bill is written in.')) {
      setName('');
      setAmount('');
    }
  };
  const left = m.minor - m.billsMinor;
  return (
    <Part title="Money" about="Income is YuhShi’s own part, on the day it became YuhShi’s. A plan for a year counts in the month it was paid.">
      <Tiles items={[['Income', money(m.minor)], ['Bills written in', money(m.billsMinor)], [left < 0 ? 'Short by' : 'Left over', m.bills.length ? money(Math.abs(left)) : 'No bills yet']]} />
      {m.byKind.length ? (
        <ul className={c.list} aria-label="Income by service">
          {m.byKind.map((k) => (
            <li key={k.kind} className={c.line}>
              <span>{KIND[k.kind] ?? 'Other'}</span>
              <span>{money(k.minor)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <h3>Bills</h3>
      <p className="muted">What partners, hosting and staff really cost this month.</p>
      {m.bills.length ? (
        <ul className={c.list} aria-label="Bills">
          {m.bills.map((b) => (
            <li key={b.id} className={c.line}>
              <span dir="auto" className="break">{b.name}</span>
              <span className={c.sum}>
                <span>{money(b.usdMinor)}</span>
                <button type="button" className="button quiet danger-text" disabled={busy} aria-label={`Take out ${b.name}, ${money(b.usdMinor)}`} onClick={() => void go('DELETE', `bills/${encodeURIComponent(b.id)}`, {}, 'The bill is taken out.')}>
                  Take out
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="row">
        <div className="field grow">
          <label htmlFor={`${uid}-n`}>Whose bill</label>
          <input id={`${uid}-n`} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </div>
        <div className="field grow">
          <label htmlFor={`${uid}-a`}>Amount in US dollars</label>
          <input id={`${uid}-a`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />
        </div>
        <button type="button" className="button secondary" disabled={busy} onClick={() => void add()}>
          Write in
        </button>
      </div>
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
    </Part>
  );
}
/** "1,250.50" or "0.05"; anything else is no number, and the server says so. */
const numberOf = (words: string): number | null => (/^\d{1,3}(,\d{3})*(\.\d+)?$|^\d+(\.\d+)?$/.test(words.trim()) ? Number(words.trim().replace(/,/g, '')) : null);

/** A number and why, for a price or a budget. */
function Change({ label, hint, why, now, save }: { label: string; hint?: string; why: string; now: number; save: (usd: number | null, note: string) => Promise<string> }) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <button type="button" className="button quiet" aria-label={`Change: ${label}`} onClick={() => { setValue(String(now)); setNote(''); setProblem(''); setOpen(true); }}>
        Change
      </button>
    );
  const go = async () => {
    setBusy(true);
    const p = await save(numberOf(value), note);
    setBusy(false);
    setProblem(p);
    if (!p) setOpen(false);
  };
  return (
    <div className="stack-sm">
      <div className="field">
        <label htmlFor={`${uid}-v`}>{label}</label>
        <input id={`${uid}-v`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" autoFocus />
        {hint ? <p className="hint">{hint}</p> : null}
      </div>
      <div className="field">
        <label htmlFor={`${uid}-w`}>{why}</label>
        <input id={`${uid}-w`} value={note} maxLength={R.limits.note} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
      </div>
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="row">
        <button type="button" className="button primary" disabled={busy} onClick={() => void go()}>
          Save
        </button>
        <button type="button" className="button quiet" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function FreeCosts({ d, send }: { d: Loaded; send: Send }) {
  const k = d.costs;
  const usedOf = (id: string) => k.byThing.find((x) => x.id === id)!.usd;
  return (
    <Part title="What it costs" about="Worked out from what was really used. Write in the real price from a bill, and it counts from the month you change it.">
      <Tiles
        items={[
          ['All Free members', usd(k.freeUsd), people(k.freePeople)],
          ['Each Free member', k.freePeople ? usd(k.freeUsd / k.freePeople) : 'None yet', `Planned: ${usd(k.budgetEach)}`],
          ['People with a paid plan', usd(k.paidUsd)],
          ['For everyone', usd(k.sharedUsd), 'Can’t be put on one country'],
        ]}
      />
      <ul className={c.list} aria-label="By what it is for">
        {k.prices.map((p) => {
          const t = thing(p.id);
          return (
            <li key={p.id}>
              <div className={c.line}>
                <span className={c.name}>{t.name}</span>
                <span>{`${usd(usedOf(p.id))} for Free members`}</span>
              </div>
              <p>{`${usd(p.usd)} for each ${t.unit}`} {p.set ? <span className="state good">Written in</span> : <span className="state">Estimate</span>}</p>
              <p className="muted" dir="auto">{p.from}</p>
              <Change label={`${t.name}: US dollars for each ${t.unit}`} why="Where the price is from" now={p.usd} save={(usdNow, note) => send('POST', 'prices', { thing: p.id, usd: usdNow, note }, 'The new price is saved.')} />
            </li>
          );
        })}
      </ul>
      <div className="stack-sm">
        <h3>Budget</h3>
        <p>{`${usd(k.budgetEach)} a month for each Free member, and at least ${usd(R.budget.atLeastUsd)} for a country.`}</p>
        <p className="muted">When a country goes over, its Free members get fewer new cloud translations a day until the month ends: {R.net.steps.map((s) => `${n(s.charactersADay)} characters`).join(', then ')}. What was translated before still shows, captions in calls are still translated on the phone, and no feature goes. YuhSupport and safety are never limited.</p>
        <Change label="Budget for each Free member, in US dollars a month" hint="For every country without its own." why="Why" now={k.budgetEach} save={(usdNow, note) => send('POST', 'budgets', { place: '*', usd: usdNow, note }, 'The new budget is saved.')} />
      </div>
      <p className="muted">{`Not counted here: ${R.notCounted.join(', ')}. They belong in the bills.`}</p>
    </Part>
  );
}

function Countries({ d, query, send }: { d: Loaded; query: string; send: Send }) {
  const [more, setMore] = useState(false);
  const byCode = new Map(d.costs.countries.map((x) => [x.country, x]));
  // While searching, the names that fit best come first; otherwise the country that costs the most.
  const found = query.trim() ? findMatches(ALL_COUNTRIES.filter((x) => byCode.has(x)), query, { name: countryName, code: (x) => x }).map((x) => byCode.get(x)!) : d.costs.countries;
  const shown = more ? found : found.slice(0, 20);
  if (!found.length) return <p className="muted">No country with people this month has that name.</p>;
  return (
    <>
      {shown.map((x) => (
        <details key={x.country} className="card" data-part="card">
          <summary>
            <span className="title">
              <span className="name">{countryName(x.country)}</span>
              <span className={`state ${STATE[x.state][0]}`}>{STATE[x.state][1]}</span>
            </span>
            <span>{`${usd(x.usd)} of ${usd(x.budget)}, ${usd(x.each)} a Free member`}</span>
            <span className="chev" aria-hidden="true" dangerouslySetInnerHTML={{ __html: chevron }} />
          </summary>
          <div className="body">
            <Tiles items={[['People', n(x.people), `${n(x.free)} on YuhPass Free`], ['New people', n(x.joined)], ['Income', money(x.incomeMinor)]]} />
            <ul className={c.list} aria-label={`What ${countryName(x.country)} costs`}>
              {R.things.map((t) => (
                <li key={t.id} className={c.line}>
                  <span>{t.name}</span>
                  <span>{usd(x.costs[t.id] ?? 0)}</span>
                </li>
              ))}
            </ul>
            <div className="stack-sm">
              <p>{`Budget: ${usd(x.budgetEach)} a Free member${x.own ? ', set for this country' : ', as everywhere'}.`}{x.step ? ` New cloud translations are ${n(R.net.steps[x.step - 1]!.charactersADay)} characters a day for each Free member now.` : ''}</p>
              <Change label={`Budget for each Free member in ${countryName(x.country)}, in US dollars a month`} why="Why" now={x.budgetEach} save={(usdNow, note) => send('POST', 'budgets', { place: x.country, usd: usdNow, note }, 'The new budget is saved.')} />
            </div>
          </div>
        </details>
      ))}
      {found.length > shown.length ? (
        <button type="button" className="button secondary" onClick={() => setMore(true)}>
          {`Show all ${found.length}`}
        </button>
      ) : null}
    </>
  );
}
