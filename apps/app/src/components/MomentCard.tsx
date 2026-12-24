/** Two Countries, One Moment (Master Blueprint L23 and L22): the card a YuhShi with a Swap Game ends with. Countries and the game only, never a person. */
import { useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop, SvgXml } from 'react-native-svg';
import * as emblem from '@yuhshi/brand/svg/emblem-dark';
import type { WordKey } from '@yuhshi/i18n';
import { swapGame } from '@yuhshi/registers/swap-games';
import { parts, radius, space } from '@yuhshi/tokens';
import { Button, Flag, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { shareMoment } from '../moment';
import type { SwapRound } from './SwapGame';

const S = parts.swap;

export function MomentCard({ x }: { x: { id: string; partner: { country: string | null } | null; games?: SwapRound[] } }) {
  const { w, country, snap } = useApp();
  const { rtl } = useTheme();
  const flag = useWindowDimensions().width < S.cardSmallBelow ? S.cardFlagSmall : S.cardFlag;
  const card = useRef<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<'saved' | 'failed' | null>(null);
  const mine = snap.me?.country ?? country;
  const theirs = x.partner?.country;
  const ids = [...new Set((x.games ?? []).map((g) => g.game))].filter((g) => swapGame(g));
  if (!ids.length || !mine || !theirs) return null;
  const games = ids.map((g) => w.t(`game.name.${g}` as WordKey)).join(' · ');
  const m = { from: mine, to: theirs, fromName: w.country(mine), toName: w.country(theirs), title: w.t('moment.title'), games, rtl };
  const side = (code: string, name: string) => (
    <View style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: space.xs }}>
      <View style={{ borderRadius: radius.full, borderWidth: 2, borderColor: S.card.ink }}><Flag code={code} size={flag} /></View>
      <Text variant="body.secondary" color={S.card.ink} align="center" style={{ fontWeight: '600' }}>{name}</Text>
    </View>
  );
  return (
    <View style={{ gap: space.sm }} testID={`moment-${x.id}`}>
      <View ref={card as never} collapsable={false} accessible accessibilityRole="image" accessibilityLabel={w.t('moment.said', { from: m.fromName, to: m.toName, games })} style={{ width: '100%', maxWidth: S.cardMax, minHeight: S.cardMax / S.cardAspect, borderRadius: parts.card.radius, overflow: 'hidden', backgroundColor: S.card.middle, padding: space.lg, justifyContent: 'space-between', alignItems: 'center', gap: space.md }}>
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          <Svg width="100%" height="100%">
            <Defs><LinearGradient id={`moment-${x.id}`} x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor={S.card.from} /><Stop offset="0.5" stopColor={S.card.middle} /><Stop offset="1" stopColor={S.card.to} /></LinearGradient></Defs>
            <Rect width="100%" height="100%" fill={`url(#moment-${x.id})`} />
          </Svg>
        </View>
        <View style={{ direction: 'ltr' }}><SvgXml xml={emblem.svg} width={48} height={48} /></View>
        <View style={{ width: '100%' }}>
          <View style={{ height: 28 }}><Svg width="100%" height="28" viewBox="0 0 200 28" preserveAspectRatio="none"><Path d="M50 28Q100 -16 150 28" stroke={S.card.line} strokeWidth={2.5} fill="none" /></Svg></View>
          <View style={{ flexDirection: 'row', gap: space.sm }}>{side(mine, m.fromName)}{side(theirs, m.toName)}</View>
        </View>
        <View style={{ gap: space.xs }}>
          <Text variant="heading.section" color={S.card.ink} align="center">{m.title}</Text>
          <Text variant="body.secondary" color={S.card.soft} align="center">{games}</Text>
        </View>
        <Text variant="meta.footnote" color={S.card.line} align="center">yuhshi.com</Text>
      </View>
      <Text variant="meta.footnote" tone="secondary">{w.t('moment.hint')}</Text>
      <View style={{ alignItems: 'flex-start' }}>
        <Button size="sm" variant="secondary" icon="share" label={w.t('moment.share')} loading={busy} testID={`moment-share-${x.id}`} onPress={async () => {
          setBusy(true);
          const how = await shareMoment(m, card.current);
          setBusy(false);
          setNote(how === 'saved' || how === 'failed' ? how : null);
        }} />
      </View>
      {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="moment-note">{w.t(`moment.${note}`)}</Text> : null}
    </View>
  );
}
