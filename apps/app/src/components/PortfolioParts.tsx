/** What a portfolio is drawn from (registers/portfolios.v1.json): the picture of a piece, and the door to a portfolio beside what someone offers. */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { iconSize, radius, space } from '@yuhshi/tokens';
import { Button, Icon, Text, useTheme, type IconName } from '@yuhshi/ui';
import type { PortfolioThing } from '@yuhshi/registers/portfolios';
import { useApp } from '../context';
import { askPortfolio, isUser, openPortfolio, thingWords, type PieceView } from '../portfolio';
import type { Navigate } from '../screens/Shell';
import { isolate } from '../text-breaks';
import { PictureImage, StillImage } from './Still';

export const THING_ICONS = { video: 'video', listing: 'market', app: 'yuh-store', service: 'services', course: 'learn' } as const satisfies Record<PortfolioThing, IconName>;

/** The first picture of a piece, or the still of its video, or what kind of thing it is. */
export function PieceCover({ userId, piece, size = iconSize.lg }: { userId: string; piece: { pictures: ReadonlyArray<{ id: string }>; thing: { kind: PortfolioThing; id: string } | null }; size?: number }) {
  const { colors } = useTheme();
  const first = piece.pictures[0];
  return (
    <View aria-hidden style={{ aspectRatio: 4 / 3, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.background.secondary, borderWidth: 1, borderColor: colors.border.subtle, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={piece.thing ? THING_ICONS[piece.thing.kind] : 'photo'} size={size as never} />
      {first ? <PictureImage path={`/v1/portfolios/${userId}/pictures/${first.id}`} /> : piece.thing?.kind === 'video' ? <StillImage id={piece.thing.id} thumb cover /> : null}
    </View>
  );
}
/** One piece in the grid: the picture, its name, and what they did. */
export function PieceCard({ userId, piece: p, width, onOpen, about }: { userId: string; piece: PieceView; width: number; onOpen: () => void; /** What they did, in the reader's language. */ about: string }) {
  const { w } = useApp();
  const line = [about, p.year ? String(p.year) : null].filter(Boolean).join(' · ');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[p.title, line, p.thing ? thingWords(w, p.thing.kind) : null].filter(Boolean).join('. ')} onPress={onOpen} style={{ width, gap: space.xs }} testID={`piece-${p.id}`}>
      <PieceCover userId={userId} piece={p} />
      <Text variant="body.primary" style={{ fontWeight: '600' }} numberOfLines={3} {...({ dir: 'auto' } as object)}>{isolate(p.title)}</Text>
      {line ? <Text variant="body.secondary" tone="secondary" numberOfLines={3} {...({ dir: 'auto' } as object)}>{isolate(line)}</Text> : null}
    </Pressable>
  );
}

/** Whether there is one this person may open: asked once a visit, so a page never offers an empty room. */
const known = new Map<string, boolean>();
export function PortfolioButton({ userId, nav, onOpen }: { userId: string; /** Without it the shell opens the page. */ nav?: Navigate; onOpen?: () => void }) {
  const { w, session } = useApp();
  const key = `${session.getSnapshot().me?.userId}:${userId}`;
  const [here, setHere] = useState(known.get(key) ?? false);
  useEffect(() => {
    let on = true;
    if (isUser(userId))
      void session.api.get<{ here: boolean }>(`/v1/portfolios/${userId}/here`).then((r) => {
        if (!r.ok || !on) return;
        known.set(key, r.data.here);
        setHere(r.data.here);
      });
    return () => {
      on = false;
    };
  }, [key, session, userId]);
  return here ? <Button size="sm" variant="secondary" icon="photo" label={w.t('pf.see')} onPress={() => { onOpen?.(); if (nav) openPortfolio(nav, userId); else askPortfolio(userId); }} testID="see-portfolio" /> : null;
}
