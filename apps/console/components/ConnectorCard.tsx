'use client';

import { useEffect, useRef, useState } from 'react';
import { HOW_SURE_WORDS, ROLE_WORDS, STATUS_WORDS, envSummary, type Connector } from '../lib/model';
import { iconSvg } from '@yuhshi/icons';
import { promptMs } from '@yuhshi/tokens';
import { EnvPanel } from './EnvPanel';

// Decorative: the summary already says it can open; the icon (from @yuhshi/icons) is hidden from screen readers.
const chevron = iconSvg('forward').replace(/ role="img" aria-label="[^"]*"/, '').replace(/<title>.*?<\/title>/, '');

/** One partner: what it does, how to ask for access, and its test and live environments. */
export function ConnectorCard(props: { connector: Connector; me: string; open: boolean; onOpened: () => void; refresh: () => Promise<boolean>; announce: (w: string) => void }) {
  const { connector: c } = props;
  const ref = useRef<HTMLDetailsElement>(null);
  const [copied, setCopied] = useState(false);
  const test = envSummary(c, c.environments.test);
  const live = envSummary(c, c.environments.live);
  const coverage = c.countries === 'global' ? 'Every country' : `${c.countries.length} ${c.countries.length === 1 ? 'country' : 'countries'}`;

  useEffect(() => {
    if (!props.open || !ref.current) return;
    ref.current.open = true;
    ref.current.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    ref.current.querySelector('summary')?.focus();
    props.onOpened();
  }, [props.open]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(c.requestMessage);
      setCopied(true);
      props.announce(`Request message for ${c.name} copied.`);
      // The one prompt timing across YuhShi (owner, 2026-12-11), the same as the app's notices.
      setTimeout(() => setCopied(false), promptMs);
    } catch {
      props.announce('Copying is blocked in this browser. Select the message and copy it by hand.');
    }
  };

  return (
    <details className="card" data-part="card" id={`partner-${c.id}`} ref={ref}>
      <summary>
        <span className="title">
          <span className="name">{c.name}</span>
          <span className="chip">{STATUS_WORDS[c.status] ?? c.status}</span>
        </span>
        <span className="muted roles">{c.roles.map((r) => ROLE_WORDS[r] ?? r).join(' · ')}</span>
        <span className="chev" aria-hidden="true" dangerouslySetInnerHTML={{ __html: chevron }} />
        <span className="envs">
          <span className={`state ${test.tone}`}>Test: {test.words}</span>
          <span className={`state ${live.tone}`}>Live: {live.words}</span>
        </span>
      </summary>
      <div className="body">
        <section className="about" aria-label={`About ${c.name}`}>
          <p>
            <strong>Countries it serves:</strong> {coverage}
            {c.howSure ? <span className="muted"> · {HOW_SURE_WORDS[c.howSure.level] ?? c.howSure.level}</span> : null}
          </p>
          {c.howSure ? <p className="muted">{c.howSure.note}</p> : null}
          {c.note ? <p className="muted">{c.note}</p> : null}
          <p className="links">
            <a href={c.apply} target="_blank" rel="noopener noreferrer">
              Ask {c.name} for access<span className="sr"> (opens in a new tab)</span>
            </a>
            <a href={c.docs} target="_blank" rel="noopener noreferrer">
              Developer guide<span className="sr"> (opens in a new tab)</span>
            </a>
          </p>
        </section>
        <section className="request" aria-labelledby={`req-${c.id}`}>
          <h3 id={`req-${c.id}`}>Message to send {c.name}</h3>
          <textarea readOnly value={c.requestMessage} rows={8} aria-describedby={`req-help-${c.id}`} />
          <p id={`req-help-${c.id}`} className="muted">
            Send it from a CruxOmni Group address. Keys come back to you, never by chat or email to anyone else.
          </p>
          <button type="button" className="button secondary" onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy the message'}
          </button>
        </section>
        <div className="env-grid">
          <EnvPanel connector={c} env="test" me={props.me} refresh={props.refresh} announce={props.announce} />
          <EnvPanel connector={c} env="live" me={props.me} refresh={props.refresh} announce={props.announce} />
        </div>
      </div>
    </details>
  );
}
