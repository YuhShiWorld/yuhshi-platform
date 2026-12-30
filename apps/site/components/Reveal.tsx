'use client';
import { useEffect, useRef, type ReactNode } from 'react';

/** Shows its lines one after another the first time they come into view. Without scripts, and with reduced motion, everything simply stands there. */
export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = at.current;
    if (!el || typeof IntersectionObserver === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Already on the screen: nothing people are looking at goes away to come back.
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    el.dataset.reveal = 'wait';
    const eye = new IntersectionObserver((seen) => {
      if (!seen.some((s) => s.isIntersecting)) return;
      el.dataset.reveal = 'go';
      eye.disconnect();
    }, { threshold: 0.15 });
    eye.observe(el);
    return () => eye.disconnect();
  }, []);
  return <div ref={at} className={className}>{children}</div>;
}
