'use client';

import { useId, useMemo, useState } from 'react';
import { findMatches } from '@yuhshi/registers/find';
import { ROLE_WORDS, type Connector } from '../lib/model';
import { ConnectorCard } from './ConnectorCard';

type Show = 'all' | 'keys' | 'on' | 'waiting' | 'none';

const SHOW_WORDS: Record<Show, string> = {
  all: 'Every partner',
  none: 'No keys yet',
  keys: 'Keys saved',
  on: 'Switched on somewhere',
  waiting: 'Waiting for approval',
};

function matches(c: Connector, show: Show): boolean {
  const envs = [c.environments.test, c.environments.live];
  if (show === 'none') return envs.every((e) => e.fieldsFilled.length === 0);
  if (show === 'keys') return envs.some((e) => e.fieldsFilled.length > 0);
  if (show === 'on') return envs.some((e) => e.countriesOn.length > 0);
  if (show === 'waiting') return envs.some((e) => e.waitingApprovals.length > 0);
  return true;
}

export function PartnersView(props: {
  connectors: Connector[];
  me: string;
  openId: string | null;
  onOpened: () => void;
  refresh: () => Promise<boolean>;
  announce: (words: string) => void;
}) {
  const { connectors } = props;
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const [show, setShow] = useState<Show>('all');
  const ids = { q: useId(), role: useId(), show: useId() };
  const roles = useMemo(() => [...new Set(connectors.flatMap((c) => c.roles))].sort(), [connectors]);
  const waiting = connectors.filter((c) => matches(c, 'waiting')).length;

  // The one search rule (rule "search"): names that start with what was typed first, then other words of the name.
  const list = findMatches(
    connectors.filter((c) => (!role || c.roles.includes(role)) && matches(c, show)),
    query,
    { name: (c) => c.name },
  );

  return (
    <section aria-labelledby="partners-title" className="stack">
      <div className="intro">
        <h1 id="partners-title">Partners</h1>
        <p className="muted">
          Ask each partner for keys with the ready message, paste the keys once, run the test, then switch countries on. Live needs a signed contract and a second staff
          member.
        </p>
        {waiting ? (
          <p className="message progress">
            {waiting === 1 ? '1 partner is' : `${waiting} partners are`} waiting for a second staff member to approve going live.
          </p>
        ) : null}
      </div>
      <div className="filters" role="search">
        <div className="field">
          <label htmlFor={ids.q}>Find a partner</label>
          <input id={ids.q} type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" spellCheck={false} />
        </div>
        <div className="field">
          <label htmlFor={ids.role}>What it does</label>
          <select id={ids.role} value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Everything</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {ROLE_WORDS[r] ?? r}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={ids.show}>Show</label>
          <select id={ids.show} value={show} onChange={(e) => setShow(e.target.value as Show)}>
            {(Object.keys(SHOW_WORDS) as Show[]).map((s) => (
              <option key={s} value={s}>
                {SHOW_WORDS[s]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="muted count" aria-live="polite">
        {list.length === connectors.length ? `${list.length} partners` : `${list.length} of ${connectors.length} partners`}
      </p>
      {list.length ? (
        <ul className="cards">
          {list.map((c) => (
            <li key={c.id}>
              <ConnectorCard connector={c} me={props.me} open={props.openId === c.id} onOpened={props.onOpened} refresh={props.refresh} announce={props.announce} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty" data-part="card">
          <p>No partners match.</p>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setQuery('');
              setRole('');
              setShow('all');
            }}
          >
            Clear the filters
          </button>
        </div>
      )}
    </section>
  );
}
