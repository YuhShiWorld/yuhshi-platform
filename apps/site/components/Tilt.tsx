'use client';
import { useEffect, useRef, type ReactNode } from 'react';

/** The passport leans a little towards a mouse, like a thing on a table. Nothing on touch screens or with reduced motion. */
export function Tilt({ children, className }: { children: ReactNode; className?: string }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = at.current;
    if (!el || !matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
    const lean = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--x', String(Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / r.width))));
      el.style.setProperty('--y', String(Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / r.height))));
    };
    const rest = () => { el.style.setProperty('--x', '0'); el.style.setProperty('--y', '0'); };
    const area = el.closest('section') ?? el;
    area.addEventListener('pointermove', lean as EventListener);
    area.addEventListener('pointerleave', rest);
    return () => { area.removeEventListener('pointermove', lean as EventListener); area.removeEventListener('pointerleave', rest); };
  }, []);
  return <div ref={at} className={className}>{children}</div>;
}
