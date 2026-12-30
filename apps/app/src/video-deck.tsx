/**
 * The video deck (owner, 2026-12-30: "there is a quick play loader before shows and delay screen", "surpass YouTube
 * experience", "applicable through out YuhShi ecosystem"; rule "instant-video"). The video that comes next is loaded in
 * the very player that will play it, so a swipe goes on with that player and never starts a new one:
 *
 * - `VideoDeck` keeps one player for the video on screen, the ones after it and the one before it, for as long as each is near.
 * - `DeckSeat` is the place a video shows in: the stage (it plays, with its sound) or the edge of a swipe (its first picture).
 * - In a browser the player's own <video> moves from place to place in one step, so it never loads or stops; on phones the
 *   stage gets a new view of the same player.
 * - The videos after this one start loading only once this one can play, so they never slow it down.
 */
import { VideoView, type VideoPlayer } from 'expo-video';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { useApp } from './context';
import type { Level } from './even-volume';
import { usePlaying } from './playing';
import type { Copies, Plan } from './video-data';
import { playPlan } from './video-data';
import type { Stream } from './video-follow';
import { Hosted, hostBox, type Host } from './video-host';

export type Handle = { player: VideoPlayer; view: VideoView | null };
type Fit = 'cover' | 'contain';
type Seat = { key: object; stage: boolean; fit: Fit; label: string; box: Host | null; onBlocked?: () => void; onSound?: () => void };
export type DeckItem = { id: string; copies: Copies; stream?: Stream | null; loudness?: Level | null; card?: unknown };

/** Who sits where, and the players themselves. One for each viewer. */
class Deck {
  private seats = new Map<string, Seat[]>();
  private hosts = new Map<string, Host>();
  private players = new Map<string, VideoPlayer>();
  private views = new Map<string, VideoView | null>();
  private begun = new Set<string>();
  private heard = new Set<() => void>();
  home: Host | null = null;
  /** Starts muted by the person's own choice (rule "autoplay-sound"). */
  muted = false;
  listen = (f: () => void) => (this.heard.add(f), () => void this.heard.delete(f));
  private tell() {
    for (const f of this.heard) f();
  }
  /** The stage before the edge of a swipe. */
  seat = (id: string): Seat | null => {
    const all = this.seats.get(id) ?? [];
    return all.find((s) => s.stage) ?? all[all.length - 1] ?? null;
  };
  player = (id: string): VideoPlayer | null => this.players.get(id) ?? null;
  view = (id: string): VideoView | null => this.views.get(id) ?? null;
  private place(id: string) {
    const host = this.hosts.get(id);
    const to = this.seat(id)?.box ?? this.home;
    if (host && to && host.parentNode !== to) to.appendChild(host);
  }
  sit(id: string, seat: Seat): () => void {
    this.seats.set(id, [...(this.seats.get(id) ?? []), seat]);
    // The same video again, or one that was left halfway: from its start, unless the swipe has already begun it.
    const p = this.players.get(id);
    if (seat.stage && !this.begun.delete(id) && p && p.currentTime > 0.05) p.currentTime = 0;
    this.place(id);
    this.tell();
    return () => {
      const left = (this.seats.get(id) ?? []).filter((s) => s.key !== seat.key);
      if (left.length) this.seats.set(id, left);
      else this.seats.delete(id);
      this.place(id);
      this.tell();
    };
  }
  /** A place that changed its shape or words. */
  look(id: string, fit: Fit, label: string) {
    const all = this.seats.get(id);
    const last = all?.[all.length - 1];
    if (!last || (last.fit === fit && last.label === label)) return;
    this.seats.set(id, [...all!.slice(0, -1), { ...last, fit, label }]);
    this.tell();
  }
  setHome(home: Host | null) {
    this.home = home;
    for (const id of this.hosts.keys()) this.place(id);
  }
  setHost(id: string, host: Host | null) {
    if (host) this.hosts.set(id, host);
    else {
      this.hosts.get(id)?.remove();
      this.hosts.delete(id);
    }
    this.place(id);
  }
  setPlayer(id: string, player: VideoPlayer | null) {
    if (player) this.players.set(id, player);
    else this.players.delete(id);
    this.tell();
  }
  setView(id: string, view: VideoView | null) {
    this.views.set(id, view);
  }
  /** The swipe is let go: the next video starts at once, in the person's own touch, so a browser lets it have its sound. */
  begin(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    this.begun.add(id);
    p.muted = this.muted;
    p.play();
  }
}

const Near = createContext<{ deck: Deck; ids: ReadonlySet<string> } | null>(null);
/** The deck round here, when it keeps this video. */
export function useDeck(id?: string | null): Deck | null {
  const near = useContext(Near);
  return near && (id === undefined || (id && near.ids.has(id))) ? near.deck : null;
}

/**
 * Keeps the players near the video on screen: `now`, then `next` in their order, and `before`. Nothing is kept on YuhShi Lite
 * or with Data Saver, where a video is only fetched when it is watched.
 */
export function VideoDeck({ now, next = [], before = null, children, testID }: { now: DeckItem | null; next?: DeckItem[]; before?: DeckItem | null; children: ReactNode; testID?: string }) {
  const { prefs, platform, lite } = useApp();
  const [deck] = useState(() => new Deck());
  deck.muted = prefs.videoMuted === true;
  const metered = platform.meteredData();
  const reduced = platform.reducedData();
  const off = lite || prefs.videoQuality === 'data-saver' || reduced;
  const plan = (i: DeckItem) => playPlan(i.copies, { quality: prefs.videoQuality, metered, lite, reduced });
  const kept = useRef<ReadonlySet<string>>(new Set());
  const [ready, setReady] = useState<string | null>(null);
  const near: DeckItem[] = [];
  if (!off && now) {
    const add = (i: DeckItem | null | undefined, always: boolean) => {
      if (!i || i.card || near.some((n) => n.id === i.id) || plan(i).tapFirst) return;
      if (always || kept.current.has(i.id) || ready === now.id) near.push(i);
    };
    add(now, true);
    // On mobile data only the one that comes next.
    for (const i of next.slice(0, metered ? 1 : 2)) add(i, Boolean(now.card));
    // The one before stays only if it is already here: it is never fetched again just in case.
    if (before && kept.current.has(before.id)) add(before, true);
  }
  const key = near.map((n) => n.id).join(' ');
  const ids = useMemo(() => new Set(key ? key.split(' ') : []), [key]);
  useEffect(() => void (kept.current = ids), [ids]);
  const value = useMemo(() => ({ deck, ids }), [deck, ids]);
  const nowId = now?.id ?? null;
  const player = useSyncExternalStore(deck.listen, () => (nowId ? deck.player(nowId) : null), () => null);
  useEffect(() => {
    if (!nowId || !player) return;
    if (player.status === 'readyToPlay') return setReady(nowId);
    const on = player.addListener('statusChange', ({ status }) => status === 'readyToPlay' && setReady(nowId));
    return () => on.remove();
  }, [nowId, player]);
  return (
    <Near.Provider value={value}>
      {children}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0, zIndex: -1, overflow: 'hidden' }} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={testID ?? 'next-up'}>
        {Platform.OS === 'web' ? <Home deck={deck} /> : null}
        {near.map((i) => <Kept key={i.id} deck={deck} item={i} plan={plan(i)} />)}
      </View>
    </Near.Provider>
  );
}

const whole = { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' } as const;

function Home({ deck }: { deck: Deck }) {
  const box = useRef<ComponentRef<typeof View>>(null);
  useLayoutEffect(() => {
    deck.setHome(box.current as unknown as Host);
    return () => deck.setHome(null);
  }, [deck]);
  return <View ref={box} style={whole} />;
}

/** One player, for as long as its video is near. */
function Kept({ deck, item, plan }: { deck: Deck; item: DeckItem; plan: Plan }) {
  const seat = useSyncExternalStore(deck.listen, () => deck.seat(item.id), () => null);
  const on = seat?.stage === true;
  const { player } = usePlaying({ id: item.id, copy: plan.copy, limit: plan.limit, stream: item.stream ?? null, loudness: item.loudness ?? null, on, onBlocked: seat?.onBlocked, onSound: seat?.onSound });
  useLayoutEffect(() => {
    deck.setPlayer(item.id, player);
    return () => deck.setPlayer(item.id, null);
  }, [deck, item.id, player]);
  const [host] = useState(hostBox);
  useLayoutEffect(() => {
    if (!host) return;
    deck.setHost(item.id, host);
    return () => deck.setHost(item.id, null);
  }, [deck, item.id, host]);
  if (!host) return null;
  return (
    <Hosted host={host}>
      <View style={whole} testID={`video-player-${item.id}`}>
        <VideoView ref={(v) => deck.setView(item.id, v)} player={player} nativeControls={false} allowsPictureInPicture playsInline contentFit={seat?.fit ?? 'contain'} accessibilityLabel={seat?.label} style={{ width: '100%', height: '100%' }} />
      </View>
    </Hosted>
  );
}

/** Where a kept video shows. On the stage it plays; at the edge of a swipe its first picture waits. */
export function DeckSeat({ deck, id, stage, fit, label, onBlocked, onSound, onHandle }: { deck: Deck; id: string; stage: boolean; fit: Fit; label: string; onBlocked?: () => void; onSound?: () => void; onHandle?: (h: Handle | null) => void }) {
  const box = useRef<ComponentRef<typeof View>>(null);
  const view = useRef<VideoView>(null);
  // The newest of these without taking a new seat each time the stage is drawn.
  const says = useRef({ onBlocked, onSound });
  says.current = { onBlocked, onSound };
  useLayoutEffect(
    () => deck.sit(id, { key: {}, stage, fit, label, box: Platform.OS === 'web' ? (box.current as unknown as Host) : null, onBlocked: () => says.current.onBlocked?.(), onSound: () => says.current.onSound?.() }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deck, id, stage],
  );
  useLayoutEffect(() => deck.look(id, fit, label), [deck, id, fit, label]);
  const player = useSyncExternalStore(deck.listen, () => deck.player(id), () => null);
  useEffect(() => {
    if (!player || !onHandle) return;
    onHandle({ player, view: Platform.OS === 'web' ? deck.view(id) : view.current });
    return () => onHandle(null);
  }, [deck, id, player, onHandle]);
  if (Platform.OS === 'web') return <View ref={box} pointerEvents="none" style={whole} testID={stage ? undefined : `peek-${id}`} />;
  // A phone has few picture decoders: the edge of a swipe shows the still, the stage the player.
  return stage && player ? <VideoView ref={view} player={player} nativeControls={false} allowsPictureInPicture contentFit={fit} accessibilityLabel={label} style={whole} testID={`video-player-${id}`} /> : null;
}
