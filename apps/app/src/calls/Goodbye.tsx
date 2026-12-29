/**
 * After a call (registers/calls.v1.json goodbye; owner, 2026-12-08): thanks for the conversation, Keep up with who was
 * in it, and the passport stamp it gave. Where there is nothing to do it is one passing line, never a card. Nothing
 * after a Report or a Block, and never how long the call was.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Flag, Icon, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { useKeepUpToggle } from '../components/KeepUp';
import { usePopUp } from '../popups';
import { PREVIEW } from '../settings';
import { isolate } from '../text-breaks';

export type Met = { userId: string; username: string | null; displayName: string | null; country: string | null; keeping: boolean };
type Goodbye = { people: Met[]; stamp: string | null };
/** How a call may have ended and still be followed by a goodbye: never Report, Block, a move, or no answer. */
const KIND = new Set<string>(['end', 'they-left', 'left', 'ended']);
export const saysGoodbye = (how: string): boolean => KIND.has(how);
/** Someone to keep up with, or a new stamp: a card. Otherwise the thanks is one passing line. */
export const isCard = (g: Goodbye): boolean => Boolean(g.stamp) || g.people.some((p) => !p.keeping);

export function useGoodbye(tell: (words: string) => void) {
  const { w, session } = useApp();
  const [card, setCard] = useState<Goodbye | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  /** `known`: who the phone saw in the call, for the preview, which has no server behind it. */
  const after = useCallback(async (id: string, how: string, known: readonly Omit<Met, 'keeping'>[] = []) => {
    if (!saysGoodbye(how)) return;
    const r = await session.api.get<Goodbye>(`/v1/calls/${id}/goodbye`);
    const g = r.ok && r.data.people ? r.data : PREVIEW ? { people: known.map((p) => ({ ...p, keeping: false })), stamp: null } : null;
    if (!live.current || !g?.people.length) return;
    if (isCard(g)) setCard(g);
    else tell(w.t('goodbye.title'));
  }, [session, tell, w]);
  return { card, after, close: useCallback(() => setCard(null), []) };
}

export function GoodbyeCard({ card, onClose }: { card: Goodbye | null; onClose: () => void }) {
  const { w } = useApp();
  const mine = usePopUp('goodbye', card !== null);
  const keep = useKeepUpToggle();
  const [now, setNow] = useState<Record<string, boolean>>({});
  useEffect(() => setNow({}), [card]);
  return (
    <AppSheet open={mine} title={w.t('goodbye.title')} onClose={onClose} testID="goodbye">
      <View style={{ gap: space.md, paddingBottom: space.sm }}>
        {card?.stamp ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} testID="goodbye-stamp">
            <Icon name="passport" />
            <Text variant="body.primary" style={{ flexShrink: 1 }}>{w.t('goodbye.stamp', { country: w.country(card.stamp) })}</Text>
          </View>
        ) : null}
        {card?.people.some((p) => !p.keeping) ? <Text variant="body.secondary" tone="secondary">{w.t('goodbye.line')}</Text> : null}
        {card?.people.map((p) => {
          const name = p.displayName ?? (p.username ? `@${p.username}` : w.t('video.someone'));
          const on = now[p.userId] ?? p.keeping;
          return (
            // The name gives way first and wraps; the button keeps its size, under the name where there is no room.
            <View key={p.userId} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }} testID={`goodbye-${p.userId}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexGrow: 1, flexShrink: 1, flexBasis: 140 }}>
                {p.country ? <Flag code={p.country} size={24} /> : null}
                <Text variant="body.primary" bold style={{ flexShrink: 1 }}>{isolate(name)}</Text>
              </View>
              <View><Button size="sm" selected={on} icon={on ? 'check' : 'add'} label={w.t(on ? 'video.rail.keeping' : 'video.rail.keepUp')} accessibilityLabel={w.t(on ? 'video.keepingUpName' : 'video.keepUpWith', { name })} onPress={() => keep.toggle(p.userId, name, !on, (v) => setNow((s) => ({ ...s, [p.userId]: v })))} testID={`goodbye-keep-${p.userId}`} /></View>
            </View>
          );
        })}
      </View>
    </AppSheet>
  );
}
