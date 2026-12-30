/** A video element placed inside a View (the web build draws Views as elements). The phone builds have VideoTile.native.tsx. */
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { moveCss } from '@yuhshi/ui';
import { onSoundAllowed } from '../sound-first';

export interface VideoTileProps {
  stream?: MediaStream | null;
  src?: string;
  muted: boolean;
  mirror?: boolean;
  soft: boolean;
  label: string;
  testID: string;
  /** A shown screen: whole, never cropped. */
  whole?: boolean;
}
export function VideoTile({ stream, src, muted, mirror, soft, label, testID, whole }: VideoTileProps) {
  const host = useRef<unknown>(null);
  const el = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const h = host.current as unknown as HTMLElement | null;
    if (!h || typeof document === 'undefined') return;
    const v = document.createElement('video');
    v.muted = muted;
    v.playsInline = true;
    v.autoplay = true;
    v.loop = Boolean(src);
    v.setAttribute('aria-hidden', 'true');
    v.dataset.nowTile = testID;
    Object.assign(v.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover', transition: `filter ${moveCss('small')}` });
    h.appendChild(v);
    el.current = v;
    return () => {
      v.srcObject = null;
      v.remove();
      el.current = null;
    };
  }, [src, testID]);  // eslint-disable-line react-hooks/exhaustive-deps
  // A shown screen is seen whole (nothing cut off its edges); a face fills the picture.
  useEffect(() => {
    if (el.current) el.current.style.objectFit = whole ? 'contain' : 'cover';
  }, [whole]);
  // Sound on or off for you (the call's Sound button): the same element, so the picture never blinks.
  const firstMute = useRef(true);
  useEffect(() => {
    if (firstMute.current) return void (firstMute.current = false);
    if (el.current) el.current.muted = muted;
  }, [muted]);
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    if (src) v.src = src;
    else v.srcObject = stream ?? null;
    // The other person is heard at once (owner, 2026-12-10, sound first). Where a browser refuses sound before a
    // first tap, the picture plays muted and the sound comes back at the first tap or key.
    let cancel = () => undefined as void;
    void Promise.resolve(v.play?.()).catch(() => {
      if (v.muted) return;
      v.muted = true;
      void Promise.resolve(v.play?.()).catch(() => undefined);
      cancel = onSoundAllowed(() => {
        v.muted = false;
      });
    });
    return () => cancel();
  }, [stream, src]);
  useEffect(() => {
    if (!el.current) return;
    // Softened until both have tapped Ready: blurred enough that nothing can be made out.
    el.current.style.filter = soft ? 'blur(28px) saturate(0.6)' : 'none';
    el.current.style.transform = mirror ? 'scaleX(-1)' : 'none';
  }, [soft, mirror]);
  return <View ref={host as never} accessible accessibilityLabel={label} style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, overflow: 'hidden' }} testID={testID} />;
}
