import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, View } from 'react-native';
import { cinemaFor, control, parts, space } from '@yuhshi/tokens';
import { Check, Flag, Text } from '@yuhshi/ui';
import { calls } from '@yuhshi/registers/calls';
import type { WordKey } from '@yuhshi/i18n';
import { AppSheet } from '../components/AppSheet';
import { StickerArt } from '../components/StickerArt';
import { useApp } from '../context';
import type { CaptionLink } from './live-captions';

/**
 * Reactions in a call (registers/calls.v1.json reactions; owner, 2026-12-08): one of eight, shown over the pictures for
 * a moment with who sent it, and gone. They travel the way captions do, straight between the phones or through the
 * room, and nothing about them is kept or counted.
 */
const R = calls.reactions;
/** One that came from YuhShi's server: who sent it and when. */
export type Reacted = { userId: string; name: string | null; country: string | null; id: CallReaction; at: string };
export type CallReaction = (typeof R.all)[number]['id'];
export type Shown = { key: number; id: CallReaction; from: string };
const IDS = new Set<string>(R.all.map((x) => x.id));

export const reactionMessage = (id: CallReaction) => JSON.stringify({ v: 1, react: id });
export function readReaction(raw: unknown): CallReaction | null {
  if (typeof raw !== 'string' || raw.length > 60) return null;
  try {
    const m = JSON.parse(raw) as { v?: unknown; react?: unknown };
    return m.v === 1 && typeof m.react === 'string' && IDS.has(m.react) ? (m.react as CallReaction) : null;
  } catch {
    return null;
  }
}
/** Whether this person's next one shows: a flood from a changed app never fills the screen. */
export function mayShow(last: Map<string, number>, from: string, now: number): boolean {
  if (now - (last.get(from) ?? -Infinity) < R.everyMs) return false;
  last.set(from, now);
  return true;
}

/** "Two countries": the sender's flag, then the first other country in the call; one flag when everyone shares it. */
export const pairFlags = (mine: string | null | undefined, all: readonly (string | null | undefined)[]): string[] =>
  [mine, all.find((c) => c && c !== mine)].filter((c): c is string => !!c);

export function useCallReactions(link: CaptionLink | null, o: { me: string; hidden?: ReadonlySet<string>; /** A crowd: shown, never read aloud one after another. */ quiet?: boolean; nameOf: (id: string) => string }) {
  const { w } = useApp();
  const [shown, setShown] = useState<Shown[]>([]);
  const last = useRef(new Map<string, number>());
  const n = useRef(0);
  const now = useRef(o);
  now.current = o;
  const show = useCallback((id: CallReaction, from: string) => {
    if (now.current.hidden?.has(from) || !mayShow(last.current, from, Date.now())) return;
    const key = ++n.current;
    setShown((s) => [...s.filter((x) => x.from !== from), { key, id, from }].slice(-R.atOnce));
    if (!now.current.quiet && from !== now.current.me && Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(w.t('call.react.from', { name: now.current.nameOf(from), what: w.t(`call.react.${id}` as WordKey) }));
    setTimeout(() => setShown((s) => s.filter((x) => x.key !== key)), R.showMs);
  }, [w]);
  useEffect(() => link?.listen((raw, from) => {
    const id = readReaction(raw);
    if (id) show(id, from);
  }), [link, show]);
  const send = useCallback((id: CallReaction) => {
    link?.send(reactionMessage(id));
    show(id, now.current.me);
  }, [link, show]);
  return { shown: shown.filter((x) => !o.hidden?.has(x.from)), send };
}

/**
 * Where most people only watch and send nothing through the room itself, reactions go to YuhShi's server and come back
 * with what the room already asks for. This is that road in the shape of a link, so the rest is the same everywhere.
 */
export function useServedReactions(sendOne: (id: CallReaction) => void, fresh: readonly Reacted[] | null | undefined) {
  const { w } = useApp();
  const heard = useRef(new Set<(raw: string, from: string) => void>());
  const by = useRef(new Map<string, Reacted>());
  const go = useRef(sendOne);
  go.current = sendOne;
  const link = useMemo<CaptionLink>(() => ({
    send: (raw) => {
      const id = readReaction(raw);
      if (id) go.current(id);
    },
    listen: (fn) => {
      heard.current.add(fn);
      return () => void heard.current.delete(fn);
    },
  }), []);
  const nameOf = useCallback((id: string) => by.current.get(id)?.name ?? w.t('video.someone'), [w]);
  const countryOf = useCallback((id: string) => by.current.get(id)?.country ?? null, []);
  const reactions = useCallReactions(link, { me: 'you', quiet: true, nameOf });
  // Newest first from the server: shown in the order they were sent, each once.
  useEffect(() => {
    for (const x of [...(fresh ?? [])].reverse()) {
      if (by.current.get(x.userId)?.at === x.at) continue;
      by.current.set(x.userId, x);
      heard.current.forEach((f) => f(reactionMessage(x.id), x.userId));
    }
  }, [fresh]);
  return { ...reactions, nameOf, countryOf };
}

/** One reaction's picture. "Two countries" is the flags of the two people, or of the one who sent it. */
function Art({ id, size, flags }: { id: CallReaction; size: number; flags: readonly string[] }) {
  const r = R.all.find((x) => x.id === id)! as { emoji?: string; sticker?: string };
  if (r.sticker) return <StickerArt id={r.sticker} size={size} color="#FFFFFF" still />;
  if (r.emoji) return <Text variant="heading.screen" style={{ fontSize: Math.round(size * 0.8), lineHeight: size }} aria-hidden>{r.emoji}</Text>;
  return (
    <View style={{ flexDirection: 'row' }}>
      {flags.slice(0, 2).map((c, i) => <View key={`${c}-${i}`} style={i ? { marginStart: -Math.round(size * 0.15) } : null}><Flag code={c} size={Math.round(size * 0.62)} /></View>)}
    </View>
  );
}

/** Over the pictures, never over a tool, and it takes no touches. */
export function CallReactions({ quiet = false, shown, me, nameOf, flagsOf }: { quiet?: boolean; shown: readonly Shown[]; me: string; nameOf: (id: string) => string; flagsOf: (id: string) => readonly string[] }) {
  const { w } = useApp();
  const cinema = cinemaFor('dark');
  if (!shown.length) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', start: space.xs, top: '30%', maxWidth: '80%', gap: space.xs, alignItems: 'flex-start' }} accessibilityLiveRegion={quiet ? 'none' : 'polite'} testID="call-reactions">
      {shown.map((s) => (
        <View key={s.key} accessible accessibilityLabel={w.t('call.react.from', { name: s.from === me ? w.t('group.you') : nameOf(s.from), what: w.t(`call.react.${s.id}` as WordKey) })} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, backgroundColor: cinema.glassSolid, borderWidth: 1, borderColor: cinema.glassBorder, borderRadius: parts.card.radius, paddingHorizontal: space.sm, paddingVertical: space.xxs, maxWidth: '100%' }} testID={`call-reaction-${s.id}`}>
          <Art id={s.id} size={R.size} flags={flagsOf(s.from)} />
          <Text variant="meta.footnote" color={cinema.ink} bold numberOfLines={1} style={{ flexShrink: 1 }} {...({ dir: 'auto' } as object)}>{s.from === me ? w.t('group.you') : nameOf(s.from)}</Text>
        </View>
      ))}
    </View>
  );
}

export function ReactSheet({ open, onClose, onPick, flags, host }: { /** For the host of a room: on or off for everyone. */ host?: { on: boolean; onChange: (on: boolean) => void }; open: boolean; onClose: () => void; onPick: (id: CallReaction) => void; flags: readonly string[] }) {
  const { w } = useApp();
  return (
    <AppSheet open={open} title={w.t('call.react.title')} onClose={onClose} testID="call-react-sheet">
      {host ? <Check label={w.t('pub.reactions')} hint={w.t('room.reactionsHint')} checked={host.on} onChange={host.onChange} testID="react-for-all" /> : null}
      {host && !host.on ? null : <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
        {R.all.map((r) => (
          <Pressable
            key={r.id}
            accessibilityRole="button"
            accessibilityLabel={w.t(`call.react.${r.id}` as WordKey)}
            onPress={() => {
              onPick(r.id as CallReaction);
              onClose();
            }}
            style={{ flexBasis: '25%', minWidth: 76, flexGrow: 1, minHeight: control.height, alignItems: 'center', gap: space.xxs, paddingVertical: space.sm, paddingHorizontal: space.xxs }}
            testID={`call-react-${r.id}`}
          >
            <View style={{ height: R.size + 8, justifyContent: 'center' }}><Art id={r.id as CallReaction} size={R.size} flags={flags} /></View>
            <Text variant="meta.footnote" tone="secondary" style={{ textAlign: 'center' }}>{w.t(`call.react.${r.id}` as WordKey)}</Text>
          </Pressable>
        ))}
      </View>}
    </AppSheet>
  );
}
