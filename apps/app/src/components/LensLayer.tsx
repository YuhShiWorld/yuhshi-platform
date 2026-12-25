/** The chosen lens over the camera's live picture (web). The camera records without it; YuhEdit opens with it on. */
import { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { lenses, type LensPick } from '@yuhshi/registers/lenses';
import { drawLens, readyLens } from '../create/lens';
import { useReducedMotion } from '../reduced-motion';

export function LensLayer({ lens }: { lens: LensPick | null }) {
  const host = useRef<unknown>(null);
  const still = useReducedMotion();
  useEffect(() => {
    const el = host.current as HTMLElement | null;
    if (!lens || !el || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const c = document.createElement('canvas');
    Object.assign(c.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
    c.setAttribute('aria-hidden', 'true');
    c.dataset.testid = 'lens-layer';
    el.appendChild(c);
    const ctx = c.getContext('2d');
    let frame = 0;
    let live = true;
    const from = performance.now();
    const draw = () => {
      const k = Math.min(1.5, window.devicePixelRatio || 1);
      const w = Math.round(el.clientWidth * k);
      const h = Math.round(el.clientHeight * k);
      if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
      ctx?.clearRect(0, 0, w, h);
      if (ctx && w && h) drawLens(ctx, lens, w, h, still ? lenses.motion.stillAt : (performance.now() - from) / 1000);
      if (!still) frame = requestAnimationFrame(draw);
    };
    void readyLens(lens).then(() => live && draw());
    const seen = still && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(draw) : null;
    seen?.observe(el);
    return () => {
      live = false;
      seen?.disconnect();
      cancelAnimationFrame(frame);
      c.remove();
    };
  }, [lens, still]);
  return <View ref={host as never} pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, overflow: 'hidden' }} />;
}
