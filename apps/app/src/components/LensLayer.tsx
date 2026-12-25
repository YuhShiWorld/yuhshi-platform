/**
 * The chosen lens over the camera's live picture. The camera records without it; YuhEdit opens with it on. With another
 * background (web), this draws the camera's picture itself, the person over what is behind them, so what is seen is what
 * the finished video shows.
 */
import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { backOf, lenses, type LensPick } from '@yuhshi/registers/lenses';
import { Backdrop } from '../create/backdrop';
import { drawLens, readyLens } from '../create/lens';
import { loadFinder } from '../create/person';
import { useReducedMotion } from '../reduced-motion';
import { LensSvg } from './LensSvg';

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
    const behind = backOf(lens);
    const back = behind ? new Backdrop(null, true) : null;
    if (back) void loadFinder().then((f) => back.arrived(f));
    const draw = async () => {
      const video = back ? el.parentElement?.querySelector('video') : null;
      // Another background is drawn no larger than a phone's picture: enough to choose by, light enough to keep up.
      const k = Math.min(back ? 720 / Math.max(1, Math.min(el.clientWidth, el.clientHeight)) : 1.5, window.devicePixelRatio || 1);
      const w = Math.round(el.clientWidth * k);
      const h = Math.round(el.clientHeight * k);
      if (ctx && w && h) {
        if (back && video && video.readyState >= 2 && video.videoWidth) {
          const { videoWidth: vw, videoHeight: vh } = video;
          const s = Math.min(vw / w, vh / h);
          await back.paint(video, behind!, { from: { x: (vw - w * s) / 2, y: (vh - h * s) / 2, w: w * s, h: h * s }, w, h });
          if (!live) return;
        }
        if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
        ctx.clearRect(0, 0, w, h);
        if (back) {
          ctx.save();
          // The front camera shows like a mirror; the lens on top never does.
          if (video?.style.transform.includes('-1')) ctx.setTransform(-1, 0, 0, 1, w, 0);
          ctx.drawImage(back.canvas, 0, 0, w, h);
          ctx.restore();
        }
        drawLens(ctx, lens, w, h, still ? lenses.motion.stillAt : (performance.now() - from) / 1000);
      }
      if (live && (!still || back)) frame = requestAnimationFrame(() => void draw());
    };
    void readyLens(lens).then(() => live && void draw());
    const seen = still && !back && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => void draw()) : null;
    seen?.observe(el);
    return () => {
      live = false;
      seen?.disconnect();
      cancelAnimationFrame(frame);
      c.remove();
    };
  }, [lens, still]);
  if (Platform.OS !== 'web') return lens ? <Phone lens={lens} still={still} /> : null;
  return <View ref={host as never} pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, overflow: 'hidden' }} />;
}

/** On phones the same shapes are drawn over the camera, moving a few times a second so filming stays smooth. */
function Phone({ lens, still }: { lens: LensPick; still: boolean }) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [at, setAt] = useState<number>(lenses.motion.stillAt);
  useEffect(() => {
    if (still) return setAt(lenses.motion.stillAt);
    const from = Date.now();
    const t = setInterval(() => setAt((Date.now() - from) / 1000), 1000 / lenses.motion.phoneFramesPerSecond);
    return () => clearInterval(t);
  }, [lens, still]);
  return (
    <View pointerEvents="none" onLayout={(e) => setBox({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) })} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, overflow: 'hidden' }} testID="lens-layer">
      {box.w ? <LensSvg lens={lens} width={box.w} height={box.h} at={at} /> : null}
    </View>
  );
}
