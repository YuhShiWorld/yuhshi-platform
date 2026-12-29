'use client';

import { useEffect, useId, useState, type ButtonHTMLAttributes } from 'react';

export type Needs = ReadonlyArray<string | false | null | undefined>;

/**
 * The button of every form in the Console (rule "ready-to-send"; owner, 2026-12-29): it never goes grey because
 * something is missing. A tap too early says what is missing and what to do, beside the button and read aloud.
 */
export function Act({ needs, onClick, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { needs: Needs }) {
  const [asked, setAsked] = useState(false);
  const id = useId();
  const all = [...new Set(needs.filter((n): n is string => !!n))];
  const ready = all.length === 0;
  useEffect(() => {
    if (ready) setAsked(false);
  }, [ready]);
  return (
    <span className="act">
      <button
        type={type}
        {...rest}
        aria-describedby={asked ? id : undefined}
        onClick={(e) => {
          if (ready) return onClick?.(e);
          e.preventDefault();
          setAsked(true);
        }}
      />
      {asked ? <span id={id} role="alert">{all.map((n) => <span key={n} className="error">{n}</span>)}</span> : null}
    </span>
  );
}
