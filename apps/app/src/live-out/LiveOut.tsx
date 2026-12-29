/**
 * /live-out: the page YuhShi's own recorder opens to send a Public YuhPub to other platforms
 * (registers/live-elsewhere.v1.json). It joins the room unseen with the recorder's pass, and takes the picture and
 * sound only of the people the server names in the room's note: the host, and people on screen who said yes to it.
 * Nobody named, nobody shown. No chat, no names, no numbers. When the note says so it leaves every camera at once and
 * plays the closing. The recorder starts and stops on the two words this page writes to the console.
 */
import { useEffect, useRef } from 'react';
import { useFonts } from 'expo-font';
import { Figtree_600SemiBold } from '@expo-google-fonts/figtree/600SemiBold';
import { Figtree_700Bold } from '@expo-google-fonts/figtree/700Bold';
import { create } from '@yuhshi/registers';
import { liveElsewhere as L, readOutside, type LiveShape, type OutsideNote } from '@yuhshi/registers/live-elsewhere';
import { brand } from '@yuhshi/tokens';
import { PREVIEW } from '../settings';
import { loadLogos, type MarkDraw } from '../create/video/paint';
import { loadFlags, OutsidePicture, type Seen, type Source } from './picture';

const NOBODY: OutsideNote = { shown: [], username: null, countries: [] };
const query = () => new URLSearchParams(window.location.search);

export default function LiveOut() {
  const [fonts, fontError] = useFonts({ Figtree_600SemiBold, Figtree_700Bold });
  const box = useRef<HTMLDivElement | null>(null);
  const ready = fonts || !!fontError;
  useEffect(() => {
    if (!ready || !box.current) return;
    const q = query();
    const url = q.get('url');
    const token = q.get('token');
    // Somebody opened it by hand: the app is the place to be.
    if (!PREVIEW && (!url || !token)) return window.location.replace('/');
    const stop = run(box.current, { url, token, shape: q.get('layout') === 'tall' ? 'tall' : 'wide' });
    return () => stop();
  }, [ready]);
  return <div ref={box} data-testid="live-out" style={{ position: 'fixed', inset: 0, background: brand.universe, overflow: 'hidden' }} />;
}

function run(into: HTMLElement, o: { url: string | null; token: string | null; shape: LiveShape }): () => void {
  let on = true;
  let frame = 0;
  let leave = () => undefined as void;
  let note = NOBODY;
  let closingAt: number | null = null;
  let ended = false;
  let flags: Record<string, HTMLImageElement> = {};
  /** What is on screen now, read fresh for every frame. */
  let seen: () => Seen[] = () => [];
  let drop = () => undefined as void;
  const born = performance.now();
  const size = L.shapes[o.shape];
  void (async () => {
    // Nothing on this page is written in them, so the browser is asked for the canvas's own letters.
    await Promise.all(['Figtree_600SemiBold', 'Figtree_700Bold'].map((f) => document.fonts?.load(`16px ${f}`))).catch(() => undefined);
    const picture = new OutsidePicture(size.width, size.height, await loadLogos());
    if (!on) return;
    const c = picture.painter.canvas;
    Object.assign(c.style, { width: '100%', height: '100%', objectFit: 'contain', display: 'block' });
    into.replaceChildren(c);
    const hear = (raw: string | undefined) => {
      note = readOutside(raw) ?? NOBODY;
      void loadFlags(note.countries).then((f) => (flags = f));
      if (note.closing && closingAt === null) {
        closingAt = performance.now();
        drop();
        const sound = new Audio(create.mark.endCard.sound.web);
        setTimeout(() => void sound.play().catch(() => undefined), create.mark.endCard.sound.startSeconds * 1000);
      }
    };
    const every = 1000 / L.video.framesPerSecond - 2;
    let last = 0;
    const paint = (now: number) => {
      if (!on) return;
      frame = requestAnimationFrame(paint);
      if (now - last < every) return;
      last = now;
      const mark: MarkDraw = { username: note.username, codes: note.countries, rtl: false, reduced: false };
      if (closingAt === null) return picture.frame((now - born) / 1000, seen(), mark);
      if (!picture.closing((now - closingAt) / 1000, mark, flags) && !ended) {
        ended = true;
        leave();
        console.log('END_RECORDING');
      }
    };
    frame = requestAnimationFrame(paint);

    if (!o.url || !o.token) {
      // The preview and the screen checks give their own people.
      Object.assign(window, { __yuhshiLiveOut: { note: (n: OutsideNote) => hear(JSON.stringify({ outside: n })), people: (p: Seen[]) => (seen = () => p.filter((x) => note.shown.includes(x.id))) } });
      return;
    }
    const lk = await import('livekit-client');
    const room = new lk.Room();
    leave = () => void room.disconnect();
    type Track = NonNullable<ReturnType<(typeof room.remoteParticipants extends Map<string, infer P> ? P : never)['getTrackPublication']>>['track'];
    const kept = new Map<Track, HTMLMediaElement>();
    const keep = () => {
      for (const p of room.remoteParticipants.values())
        for (const pub of p.trackPublications.values()) {
          const want = closingAt === null && note.shown.includes(p.identity);
          if (pub.isDesired !== want) pub.setSubscribed(want);
          if (!want && pub.track && kept.has(pub.track)) {
            pub.track.detach();
            kept.get(pub.track)!.remove();
            kept.delete(pub.track);
          }
        }
    };
    drop = () => {
      for (const [t, el] of kept) {
        t?.detach();
        el.remove();
      }
      kept.clear();
      keep();
    };
    const source = (t: Track | undefined): Source | null => {
      const v = t && kept.get(t);
      return v instanceof HTMLVideoElement && v.videoWidth && !t!.isMuted ? { image: v, width: v.videoWidth, height: v.videoHeight } : null;
    };
    seen = () =>
      note.shown.flatMap((id) => {
        const p = room.remoteParticipants.get(id);
        return p ? [{ id, camera: source(p.getTrackPublication(lk.Track.Source.Camera)?.track), screen: source(p.getTrackPublication(lk.Track.Source.ScreenShare)?.track) }] : [];
      });
    room
      .on(lk.RoomEvent.TrackSubscribed, (track, _pub, p) => {
        if (closingAt !== null || !note.shown.includes(p.identity)) return;
        const el = track.attach();
        // Drawn onto the canvas, never seen by itself; hidden outright, some browsers stop decoding it.
        Object.assign(el.style, { position: 'fixed', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' });
        document.body.append(el);
        kept.set(track, el);
      })
      .on(lk.RoomEvent.TrackUnsubscribed, (track) => {
        track.detach();
        kept.get(track)?.remove();
        kept.delete(track);
      })
      .on(lk.RoomEvent.TrackPublished, keep)
      .on(lk.RoomEvent.ParticipantConnected, keep)
      .on(lk.RoomEvent.RoomMetadataChanged, (m) => {
        hear(m);
        keep();
      })
      .on(lk.RoomEvent.Disconnected, () => {
        if (!ended && closingAt === null) console.log('END_RECORDING');
      });
    await room.connect(o.url, o.token, { autoSubscribe: false });
    if (!on) return leave();
    hear(room.metadata);
    keep();
    console.log('START_RECORDING');
  })().catch((e) => console.log('END_RECORDING', e instanceof Error ? e.message : ''));
  return () => {
    on = false;
    cancelAnimationFrame(frame);
    leave();
  };
}
