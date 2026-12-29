'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';

/** One thing that has to be true: whether it is, what to do when it isn't, and the box it is about. */
export type GoNeed = readonly [met: boolean, fix: string, field?: string];

/**
 * A button that sends or decides something (rule "before-sending"). It is never switched off without a word: pressed too early
 * it says what is still needed, and takes the person to the first box. Only `busy` switches it off.
 */
export function Go({ needs, busy = false, working = false, look = 'primary', type = 'button', onClick, children, label }: { needs: readonly GoNeed[]; busy?: boolean; working?: boolean; look?: 'primary' | 'secondary' | 'danger' | 'quiet'; type?: 'button' | 'submit'; onClick?: () => void; children: ReactNode; label?: string }) {
  const id = useId();
  const [asked, setAsked] = useState(false);
  const left = needs.filter(([met]) => !met);
  useEffect(() => { if (!left.length) setAsked(false); }, [left.length]);
  const show = asked && left.length > 0;
  // Each box it is about is marked too, until it is right.
  const boxes = show ? left.flatMap(([, , f]) => (f ? [f] : [])).join(' ') : '';
  useEffect(() => {
    const els = boxes.split(' ').flatMap((f) => (f ? [document.getElementById(f)] : [])).filter((e) => e !== null);
    els.forEach((e) => e.setAttribute('aria-invalid', 'true'));
    return () => els.forEach((e) => e.removeAttribute('aria-invalid'));
  }, [boxes]);
  return (
    <span className="go">
      <button
        type={type}
        className={`button ${look}`}
        disabled={busy}
        aria-busy={working || undefined}
        aria-label={label}
        aria-describedby={show ? id : undefined}
        onClick={(e) => {
          if (!left.length) return onClick?.();
          e.preventDefault();
          setAsked(true);
          const field = left.find(([, , f]) => f)?.[2];
          const el = field ? document.getElementById(field) : null;
          el?.scrollIntoView({ block: 'center' });
          el?.focus({ preventScroll: true });
        }}
      >
        {children}
      </button>
      <span role="alert">
        {show ? <ul id={id} className="go-needs">{left.map(([, fix]) => <li key={fix} className="error">{fix}</li>)}</ul> : null}
      </span>
    </span>
  );
}
