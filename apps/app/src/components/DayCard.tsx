/**
 * The way in to YuhShi Day from YuhWorld and YuhHome (Master Blueprint L37): one night-sky card from 7 days before until
 * the look back is over. Outside those days it draws nothing, unless `always` (YuhWorld), where it is one quiet card.
 */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { leftUntil } from '@yuhshi/registers/yuhshi-day';
import { iconSize, neutral, parts, space } from '@yuhshi/tokens';
import { DayGlobe, DaySky, DayTitle, Icon, OnVideo, Text, pressStyle, useReducedMotion, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { dayNow } from '../day';
import type { Navigate } from '../screens/Shell';

/** `spaced`: on YuhHome, where every row brings its own space above it. */
export function DayCard({ nav, always = false, spaced = false }: { nav: Navigate; always?: boolean; spaced?: boolean }) {
  const { w, country } = useApp();
  const { edge, cardPadding } = useSpacing();
  const reduced = useReducedMotion();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  const at = dayNow(now, null);
  if (at.phase === 'far' && !always) return null;
  const left = leftUntil(at.phase === 'on' ? at.endsAt : at.startsAt, now);
  const n = { days: w.number(left.days), hours: w.number(at.phase === 'on' ? left.days * 24 + left.hours : left.hours), minutes: w.number(left.minutes) };
  const edgeLine = at.phase === 'on' ? (country ? w.t('day.in', { country: w.country(country) }) : w.t('day.inPlain')) : at.phase === 'after' ? w.t('day.back') : w.t('day.comingUp');
  const line = at.phase === 'on' ? w.t('day.left', n) : w.date(`${at.phase === 'after' ? at.next.date : at.date}T12:00:00.000Z`, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${w.t('day.title')}. ${edgeLine}. ${line}`} onPress={() => nav.open('day.home')} testID="day-card" {...({ dataSet: { part: 'card' } } as object)} style={({ pressed }) => [{ marginHorizontal: edge, marginTop: spaced ? space.lg : undefined, borderRadius: parts.card.radius, overflow: 'hidden', padding: cardPadding ?? space.md }, pressStyle(pressed, reduced)]}>
      <OnVideo>
        <DaySky />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          {cardPadding ? null : <DayGlobe size={72} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="meta.footnote" color={parts.day.edge} style={{ fontWeight: '700' }}>{edgeLine}</Text>
            <DayTitle header={false}>{w.t('day.title')}</DayTitle>
            <Text variant="body.secondary" tone="secondary">{line}</Text>
          </View>
          <Icon name="forward" size={iconSize.sm} color={neutral.white} />
        </View>
      </OnVideo>
    </Pressable>
  );
}
