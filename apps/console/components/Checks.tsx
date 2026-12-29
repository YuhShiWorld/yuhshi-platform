'use client';

import { useEffect, useRef } from 'react';
import type { Check } from '@yuhshi/registers/checks';

/**
 * What has to be true before something is sent, in the Console (rule "before-sending"): an error stops it and leads to its
 * box, attention needs a yes, a warning is only said. Each says what is wrong and what to do.
 */
const NAME = { error: 'Put this right', attention: 'Look at this first', warning: 'Good to know' } as const;
export function Checks({ checks, seen, onSeen, tried, idOf }: { checks: Check[]; seen: string[]; onSeen: (ids: string[]) => void; tried: boolean; idOf: (field: string) => string }) {
  const top = useRef<HTMLDivElement>(null);
  const errors = checks.filter((c) => c.level === 'error').length;
  const told = useRef(false);
  useEffect(() => {
    if (tried && errors && !told.current) top.current?.focus();
    told.current = tried && errors > 0;
  }, [tried, errors]);
  if (!checks.length) return null;
  return (
    <div ref={top} tabIndex={-1} className="checks" role={tried && errors ? 'alert' : 'status'}>
      {(['error', 'attention', 'warning'] as const).map((level) => {
        const of = checks.filter((c) => c.level === level);
        return of.length ? (
          <section key={level} data-level={level}>
            <h3>{NAME[level]}</h3>
            <ul>
              {of.map((c) => (
                <li key={c.id}>
                  <strong>{c.words}</strong> {c.todo}
                  {c.field && level === 'error' ? <> <button type="button" className="link" onClick={() => { const el = document.getElementById(idOf(c.field!)); el?.scrollIntoView({ block: 'center' }); el?.focus(); }}>Go there</button></> : null}
                  {level === 'attention' ? <label className="check"><input type="checkbox" checked={seen.includes(c.id)} onChange={(e) => onSeen(e.target.checked ? [...seen, c.id] : seen.filter((x) => x !== c.id))} /> I’ve seen this, go on</label> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
    </div>
  );
}
