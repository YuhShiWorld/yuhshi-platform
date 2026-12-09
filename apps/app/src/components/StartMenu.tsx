/**
 * The ＋ Start a menu (owner, 2026-12-03): one heading, "Start a", and five cards rising one after another: YuhShi
 * (the largest, Fusion gradient), YuhGo, YuhGlint, YuhYarn and YuhLesson, each in its own YuhShi colour with one
 * short line. Cards that are not open to everyone carry an honest tag and say how to unlock them, never a dead end.
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, PixelRatio, Platform, Pressable, View } from 'react-native';
import { videoFormat } from '@yuhshi/registers/video';
import { brand, gradients, motion, neutral, parts, space, toCssGradient } from '@yuhshi/tokens';
import { Banner, Icon, Text, useSpacing, useTheme, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { useReducedMotion } from '../reduced-motion';
import { AppSheet } from './AppSheet';
import { buzz } from '../haptics';

export type StartChoice = 'yuhshi' | 'go' | 'glints' | 'yarns' | 'lessons';

function lengthLine(w: ReturnType<typeof useApp>['w'], seconds: number): string {
  const time = seconds < 120 ? w.t('start.seconds', { n: seconds }) : w.t('start.minutes', { n: Math.round(seconds / 60) });
  return w.t('start.upTo', { time });
}

export function StartMenu({ open, onClose, onStart, last }: { open: boolean; onClose: () => void; onStart: (c: StartChoice) => void; last: StartChoice | null }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [locked, setLocked] = useState<'go' | 'lessons' | null>(null);
  const rise = useRef([0, 1, 2, 3, 4].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (!open) {
      setLocked(null);
      rise.forEach((v) => v.setValue(0));
      return;
    }
    buzz();
    Animated.stagger(reduced ? 0 : 45, rise.map((v) => Animated.timing(v, { toValue: 1, duration: reduced ? motion.panel : motion.screen, useNativeDriver: Platform.OS !== 'web' }))).start();
  }, [open, reduced, rise]);
  const { compact, cardPadding } = useSpacing();
  const single = compact || PixelRatio.getFontScale() > 1.3;
  const max = (f: 'glints' | 'yarns' | 'lessons') => videoFormat(f).maxSeconds;
  // YuhLessons are made by teachers in YuhLearn, which is not built yet (L28).
  const lessonsOpen = false;
  // White words on colour (owner, 2026-12-09): each card is its colour's card shade, its words large and bold.
  type Card = { id: StartChoice; name: string; line: string; icon: IconName; fill: string; onFill: string; tag?: string };
  const cards: Card[] = [
    { id: 'yuhshi', name: 'YuhShi', line: w.t('start.yuhshi.line'), icon: 'exchange', fill: brand.spirit, onFill: neutral.white },
    { id: 'go', name: 'YuhGo', line: w.t('start.go.line'), icon: 'live', fill: colors.pulse.cardFill, onFill: colors.pulse.onFill, tag: w.t('start.tag.plus') },
    { id: 'glints', name: 'YuhGlint', line: lengthLine(w, max('glints')), icon: 'sunrise', fill: colors.horizon.cardFill, onFill: colors.horizon.onFill },
    { id: 'yarns', name: 'YuhYarn', line: lengthLine(w, max('yarns')), icon: 'video', fill: colors.connection.cardFill, onFill: colors.connection.onFill },
    { id: 'lessons', name: 'YuhLesson', line: lengthLine(w, max('lessons')), icon: 'learn', fill: colors.orbit.cardFill, onFill: colors.orbit.onFill, ...(lessonsOpen ? {} : { tag: w.t('start.tag.teachers') }) },
  ];
  const choose = (c: Card) => {
    if (c.id === 'go' || (c.id === 'lessons' && !lessonsOpen)) return setLocked(c.id === 'go' ? 'go' : 'lessons');
    onStart(c.id);
  };
  const tile = (c: Card, k: number, hero = false) => (
    <Animated.View
      key={c.id}
      style={{
        flexGrow: 1,
        // Two to a row, one on small screens and with large text, so the large white words always have room.
        flexBasis: hero || single ? '100%' : '40%',
        opacity: rise[k],
        transform: reduced ? [] : [{ translateY: rise[k]!.interpolate({ inputRange: [0, 1], outputRange: [space.xl, 0] }) }],
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={w.t('start.a11y', { name: c.name, line: c.line }) + (c.tag ? ` (${c.tag})` : '')}
        onPress={() => choose(c)}
        testID={`start-${c.id}`}
        style={({ pressed }) => [
          {
            minHeight: hero ? parts.start.heroMinHeight : parts.start.tileMinHeight,
            borderRadius: parts.start.tileRadius,
            padding: cardPadding ?? space.lg,
            gap: space.xs,
            justifyContent: 'space-between',
            backgroundColor: c.fill,
            opacity: pressed ? 0.9 : 1,
            borderWidth: last === c.id ? 3 : 0,
            borderColor: colors.text.primary,
          },
          hero && Platform.OS === 'web' ? ({ backgroundImage: toCssGradient(gradients.signature) } as object) : null,
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
          <Icon name={c.icon} color={c.onFill} />
          {c.tag ? (
            <View style={{ borderRadius: parts.start.tagRadius, paddingHorizontal: space.sm, paddingVertical: space.xxs, backgroundColor: colors.background.card, marginStart: 'auto' }}>
              <Text variant="label.control" color={colors.text.primary}>{c.tag}</Text>
            </View>
          ) : null}
        </View>
        <View style={{ gap: space.xxs }}>
          <Text variant="heading.section" color={c.onFill}>{c.name}</Text>
          <Text variant="heading.card" bold color={c.onFill}>{c.line}</Text>
          {last === c.id ? (
            // Small words never sit on a colour: "Last used" is a white pill, like the tags.
            <View style={{ alignSelf: 'flex-start', borderRadius: parts.start.tagRadius, paddingHorizontal: space.sm, paddingVertical: space.xxs, backgroundColor: colors.background.card }}>
              <Text variant="label.control" color={colors.text.primary}>{w.t('start.last')}</Text>
            </View>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
  return (
    <AppSheet open={open} title={w.t('start.title')} onClose={onClose} testID="start-menu">
      {locked ? <Banner tone="info" icon="lock" message={w.t(locked === 'go' ? 'start.go.locked' : 'start.lesson.locked')} testID="start-locked" /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: parts.start.gap }}>
        {cards.map((c, k) => tile(c, k, k === 0))}
      </View>
    </AppSheet>
  );
}

