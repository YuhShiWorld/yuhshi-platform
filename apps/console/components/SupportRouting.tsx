'use client';

import { useEffect, useId, useState } from 'react';
import { aboutOf, areasOf, mayBackUp, support as S, supportServices } from '@yuhshi/registers/support';
import { call } from '../lib/api';
import { TEAMS } from './SupportLive';
import { Go } from './Go';

/**
 * Where tickets go (registers/support.v1.json routing; owner, 2026-12-25): the names of services and areas, putting a
 * ticket right in one step, and for leads the team and the backup of every area, what is growing and what to change.
 */
type Route = { service: string; area: string; team: string; backup: string | null; fast: boolean; changed: boolean };
type Routes = { lead: boolean; names: { services: Record<string, string>; areas: Record<string, string> }; routes: Route[]; grows: Array<{ service: string; area: string; n: number; usual: number }>; learns: Array<{ service: string; area: string; from: string; to: string; n: number }> };
export type Names = Routes['names'];
export type Sorted = { service: string; area: string };

/** The names, asked once and again every few minutes for leads' notices. */
export function useRoutes(): { data: Routes | null; again: () => Promise<void> } {
  const [data, setData] = useState<Routes | null>(null);
  const again = async () => {
    const r = await call<Routes>('GET', '/internal/v1/support/routes');
    if (r.ok && r.routes) setData(r);
  };
  useEffect(() => {
    void again();
    const t = setInterval(() => void again(), 300_000);
    return () => clearInterval(t);
  }, []);
  return { data, again };
}
/** "YuhMarket › A refund"; a case from before services has only its topic. */
export function aboutName(names: Names | null, topics: Record<string, string>, c: { topic: string; service?: string | null; area?: string | null }): string {
  return c.service && c.area && names?.services[c.service] && names.areas[c.area] ? `${names.services[c.service]} › ${names.areas[c.area]}` : (topics[c.topic] ?? c.topic);
}
export function keyName(names: Names | null, topics: Record<string, string>, key: string): string {
  const a = aboutOf(key);
  return aboutName(names, topics, { topic: key, ...(a ?? {}) });
}
const byName = (ids: string[], names: Record<string, string>) => [...ids].sort((a, b) => (names[a] ?? a).localeCompare(names[b] ?? b, 'en'));
export const serviceIds = (names: Names) => byName(supportServices.map((s) => s.id), names.services);
export const areaIds = (names: Names, service: string) => byName(areasOf(service).map((a) => a.id), names.areas);

/** Service, then area. */
export function AboutSelects({ names, value, onChange, all, id }: { names: Names; value: { service: string; area: string }; onChange: (v: { service: string; area: string }) => void; /** In a filter: "All". */ all?: boolean; id?: string }) {
  const own = useId();
  const field = id ?? own;
  return (
    <>
      <div className="field">
        <label htmlFor={`${field}-service`}>Service</label>
        <select id={`${field}-service`} value={value.service} onChange={(e) => onChange({ service: e.target.value, area: '' })}>
          <option value="">{all ? 'All services' : 'Choose the service'}</option>
          {serviceIds(names).map((id) => <option key={id} value={id}>{names.services[id]}</option>)}
        </select>
      </div>
      {value.service ? (
        <div className="field">
          <label htmlFor={`${field}-area`}>What about it</label>
          <select id={`${field}-area`} value={value.area} onChange={(e) => onChange({ ...value, area: e.target.value })}>
            <option value="">{all ? 'Everything' : 'Choose what it is about'}</option>
            {areaIds(names, value.service).map((id) => <option key={id} value={id}>{names.areas[id]}</option>)}
          </select>
        </div>
      ) : null}
    </>
  );
}

/** A ticket sorted wrongly, put right. */
export function Resort({ names, now, inChat, step }: { names: Names; now: { service?: string | null; area?: string | null }; inChat: boolean; step: (path: string, body: object, said: string) => Promise<boolean> }) {
  const field = useId();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ service: now.service ?? '', area: now.area ?? '' });
  if (!open) return <div><button type="button" className="button quiet" onClick={() => { setV({ service: now.service ?? '', area: now.area ?? '' }); setOpen(true); }}>Change what it’s about</button></div>;
  return (
    <form className="stack-sm" onSubmit={async (e) => { e.preventDefault(); if (await step('/about', v, inChat ? 'Changed. The chat stays with you.' : 'Changed. It goes to the right team.')) setOpen(false); }}>
      <AboutSelects id={field} names={names} value={v} onChange={setV} />
      <p className="muted">{inChat ? 'The chat stays with you. Pass it on if another team should have it.' : 'It goes to the team for this at once.'} Staff see a note of it; the person doesn’t.</p>
      <div className="row"><Go needs={[[!!v.service, 'Choose the service.', `${field}-service`], [!!v.area, 'Choose what it is about.', `${field}-area`]]} type="submit">Save</Go><button type="button" className="button secondary" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}

/** For leads: which team gets which area. Changed without new code, and back to the start in one press. */
export function RoutesCard({ data, again, announce }: { data: Routes; again: () => Promise<void>; announce: (words: string) => void }) {
  const field = useId();
  const [v, setV] = useState({ service: '', area: '' });
  const [error, setError] = useState('');
  const { names } = data;
  const r = data.routes.find((x) => x.service === v.service && x.area === v.area);
  const changed = data.routes.filter((x) => x.changed);
  const save = async (body: object) => {
    const a = await call('POST', '/internal/v1/support/routes', body);
    setError(a.ok ? '' : a.message);
    announce(a.ok ? 'Saved. What waits follows.' : a.message);
    await again();
  };
  const both = (x: Sorted) => aboutName(names, {}, { topic: '', ...x });
  const teams = byName([...S.assigning.teams, 'any'], TEAMS);
  return (
    <section className="card review stack-sm" data-part="card" aria-labelledby={`${field}-routes`}>
      <h2 id={`${field}-routes`}>Where tickets go</h2>
      {data.grows.map((g) => <p key={`g${g.service}${g.area}`} className="message attention"><strong>{both(g)} is growing.</strong> {g.n} in the last day{g.usual ? `, usually about ${g.usual}` : ''}. Look for a fault, or ask for more helpers.</p>)}
      {data.learns.map((l) => (
        <div key={`l${l.service}${l.area}`} className="message attention stack-sm">
          <p><strong>{both(l)}:</strong> {l.n} went on from {TEAMS[l.from]} to {TEAMS[l.to]} in {S.routing.learns.days} days. Send new ones there from the start?</p>
          <div><button type="button" className="button secondary" onClick={() => void save({ service: l.service, area: l.area, team: l.to })}>Send them to {TEAMS[l.to]}</button></div>
        </div>
      ))}
      <p className="muted">Danger always goes to Safety, whatever is chosen here.</p>
      <AboutSelects names={names} value={v} onChange={setV} />
      {r ? (
        <>
          <div className="field">
            <label htmlFor={`${field}-team`}>Team</label>
            <select id={`${field}-team`} value={r.team} onChange={(e) => void save({ service: r.service, area: r.area, team: e.target.value, backup: null })}>{teams.map((t) => <option key={t} value={t}>{TEAMS[t]}</option>)}</select>
          </div>
          {mayBackUp(r.team) ? (
            <div className="field">
              <label htmlFor={`${field}-backup`}>If nobody there can</label>
              <select id={`${field}-backup`} value={r.backup ?? ''} onChange={(e) => void save({ service: r.service, area: r.area, team: r.team, backup: e.target.value || null })}>
                <option value="">Leads only</option>
                {teams.filter((t) => t !== r.team && t !== 'safety' && t !== 'any').map((t) => <option key={t} value={t}>{TEAMS[t]}</option>)}
              </select>
            </div>
          ) : <p className="muted">No backup team: only people a lead chose see these.</p>}
          {r.fast ? <p className="muted">These are answered before ordinary ones.</p> : null}
        </>
      ) : null}
      {error ? <p className="message attention" role="alert">{error}</p> : null}
      {changed.length ? (
        <ul className="stack-sm" role="list" style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label="Changed by a lead">
          {changed.map((x) => <li key={`${x.service}${x.area}`} className="stack-sm"><p><strong>{both(x)}</strong> <span className="muted">· {TEAMS[x.team]}{x.backup ? `, then ${TEAMS[x.backup]}` : ''} · changed by a lead</span></p><div><button type="button" className="button quiet" aria-label={`Put ${both(x)} back to how it started`} onClick={() => void save({ service: x.service, area: x.area })}>Back to how it started</button></div></li>)}
        </ul>
      ) : null}
    </section>
  );
}
