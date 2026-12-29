/**
 * YuhShi Day (registers/yuhshi-day.v1.json; Master Blueprint L37, the approved boards): the countdown before it, the Day
 * itself, this year's stamp once it is earned, and the look back the morning after. The date is worked out on the device,
 * so it is right with no connection. Nobody sees how many people take part; a person's own numbers are theirs alone.
 */
import { PersonDoor } from '../components/PersonDoor';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, Pressable, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { dayCalendar, leftUntil, worldTimes, yuhshiDay as D } from '@yuhshi/registers/yuhshi-day';
import { borderWidth, iconSize, neutral, parts, radius, space, touchTarget } from '@yuhshi/tokens';
import { Avatar, Banner, Button, cardLift, DayButton, DayGlobe, DaySky, DayStamp, DayTitle, Flag, Icon, KeyboardScroll, OnVideo, Row, Skeleton, Text, pressStyle, threadHue, useReducedMotion, useSpacing, useTheme } from '@yuhshi/ui';
import type { IconName } from '@yuhshi/icons';
import { useApp } from '../context';
import { Section } from '../components/Chrome';
import { languageName } from '../components/HopChoices';
import { useKeepUpToggle } from '../components/KeepUp';
import { LessonCard } from '../components/LessonCard';
import { ListingCard } from '../components/ListingCard';
import { dayNow, joinedLately, REGIONS, regionTime, worldShare, type DayRecap, type DayStampView, type DayState } from '../day';
import { makePostcard } from '../day-postcard';
import { dayPart, timeIn } from '../home';
import { saveFile } from '../save/save-file';
import type { Navigate } from './Shell';

const Y = parts.day;
const web = Platform.OS === 'web';
const image = (backgroundImage: string) => (web ? ({ backgroundImage } as object) : {});
type At = ReturnType<typeof dayNow>;
const dateOf = (w: { date: (d: string, o?: Intl.DateTimeFormatOptions) => string }, date: string) => w.date(`${date}T12:00:00.000Z`, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A card of the Day: glass on the night sky, the shared card on a plain page. */
function Card({ title, end, dark, children, testID }: { title?: string; end?: string; dark: boolean; children: ReactNode; testID?: string }) {
  const { colors } = useTheme();
  const { cardPadding } = useSpacing();
  return (
    <View style={{ flexGrow: 1, backgroundColor: dark ? Y.glass : colors.background.card, borderWidth: parts.card.border, borderColor: dark ? Y.glassLine : colors.border.subtle, borderRadius: parts.card.radius, padding: cardPadding ?? space.md, gap: space.sm, ...(dark ? {} : cardLift(colors.elevation.card)) }} {...({ dataSet: { part: 'card' } } as object)} testID={testID}>
      {title ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: space.sm }}>
          <Text variant="heading.card" accessibilityRole="header">{title}</Text>
          {end ? <Text variant="meta.footnote" tone="secondary">{end}</Text> : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}
function Tile({ icon, dark, size = 36 }: { icon: IconName; dark: boolean; size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: radius.md, backgroundColor: dark ? Y.glass : colors.background.secondary, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={iconSize.sm} color={colors.brand.text} />
    </View>
  );
}

/** Where the Day is on its way round the world, with the countries that joined last. */
function Travel({ at, now, country, flags }: { at: At; now: Date; country: string | null; flags: boolean }) {
  const { w } = useApp();
  const { rtl, colors } = useTheme();
  const share = worldShare(at.year, now);
  const joined = flags ? joinedLately(at.year, now) : [];
  const world = worldTimes(at.year);
  const utc = (d: Date) => `${w.date(d.toISOString(), { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' })} UTC`;
  const pair = (a: string, b: string, mid?: string) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.sm }}>
      <Text variant="meta.footnote" tone="secondary">{a}</Text>
      {mid ? <Text variant="meta.footnote" style={{ fontWeight: '700' }}>{mid}</Text> : null}
      <Text variant="meta.footnote" tone="secondary">{b}</Text>
    </View>
  );
  return (
    <View style={{ gap: space.xs }}>
      {pair(w.t('day.first', { country: w.country(D.world.startsFirst) }), w.t('day.last', { country: w.country(D.world.endsLast) }))}
      <View style={{ height: Y.knob, justifyContent: 'center', transform: rtl ? [{ scaleX: -1 }] : [] }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden testID="day-travel">
        <View style={{ height: Y.trackHeight, borderRadius: radius.full, backgroundColor: Y.track, overflow: 'hidden' }}>
          <View style={[{ width: `${share * 100}%`, height: '100%', backgroundColor: colors.connection.fill }, image(Y.trackImage)]} />
        </View>
        <View style={{ position: 'absolute', left: `${share * 100}%`, marginLeft: -Y.knob * share, width: Y.knob, height: Y.knob, borderRadius: radius.full, backgroundColor: neutral.white, borderWidth: borderWidth.control, borderColor: colors.connection.fill }} />
      </View>
      {pair(utc(world.from), utc(world.to), country ? w.t('day.you', { country: w.country(country) }) : undefined)}
      {joined.length ? (
        <View accessible accessibilityLabel={w.t('day.joiningSaid', { countries: joined.map((c) => w.country(c)).join(', ') })} style={{ flexDirection: 'row', flexWrap: 'wrap', paddingTop: space.xs, paddingStart: space.xs }} testID="day-joined">
          {joined.map((c) => <View key={c} style={{ marginStart: -space.xs }}><Flag code={c} size={iconSize.lg} ring={neutral.white} /></View>)}
        </View>
      ) : null}
    </View>
  );
}

/** The three things to do on the Day, and the stamp they lead to. Only this person sees it. */
function YourDay({ at, dark, left, stamp, onStamp, nav }: { at: At; dark: boolean; /** Computers: the stamp and the time left sit on the card. */ left: string | null; stamp: DayStampView | null; onStamp: () => void; nav: Navigate }) {
  const { w } = useApp();
  const { colors } = useTheme();
  // Very little room: the words keep it, the small picture steps aside.
  const { compact } = useSpacing();
  const paused = at.last?.paused ?? [];
  const todo = at.last?.todo;
  const teal = dark ? Y.edge : colors.brand.text;
  const items = [
    { id: 'exchange' as const, icon: 'exchange' as const, go: () => nav.open('world.yuhshi') },
    { id: 'phrase' as const, icon: 'phrasebook' as const, go: () => nav.open('world.phrasebook') },
    { id: 'mission' as const, icon: 'mission' as const, go: () => nav.open('discover.missions') },
  ].filter((i) => !(i.id === 'exchange' && paused.includes('exchange')) && !(i.id === 'mission' && paused.includes('missions')));
  return (
    <Card title={left ? undefined : w.t('day.yours')} end={w.t('day.onlyYou')} dark={dark} testID="day-yours">
      {left ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
          <StampButton year={at.year} stamp={stamp} size={parts.day.stampSmall + space.md} onPress={onStamp} />
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2 }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('day.yours')}</Text>
            <Text variant="body.secondary" tone="secondary">{left}</Text>
            <Text variant="meta.footnote" tone="secondary">{w.t('day.onlyYou')}</Text>
          </View>
        </View>
      ) : null}
      {paused.includes('stamp') && !stamp ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Icon name={stamp ? 'check' : 'lock'} size={iconSize.xs} color={teal} />
          <Text variant="body.secondary" color={teal} style={{ fontWeight: '600' }} testID="day-earn">{w.t(stamp ? 'day.earned' : 'day.earn')}</Text>
        </View>
      )}
      <View>
        {items.map((i) => {
          const done = i.id === 'exchange' ? Boolean(stamp) : Boolean(todo?.[i.id]);
          return (
            <Pressable key={i.id} accessibilityRole="link" accessibilityLabel={`${w.t(`day.todo.${i.id}` as WordKey)}. ${w.t(`day.todo.${i.id}Hint` as WordKey)}. ${w.t(done ? 'day.done' : 'day.notDone')}`} onPress={i.go} testID={`day-todo-${i.id}`}
              style={({ pressed }) => ({ minHeight: parts.row.minHeight, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, borderTopWidth: borderWidth.hairline, borderTopColor: dark ? Y.glassLine : colors.border.subtle, opacity: pressed ? 0.8 : 1 })}>
              {compact ? null : <Tile icon={i.icon} dark={dark} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text variant="body.primary" style={{ fontWeight: '600' }}>{w.t(`day.todo.${i.id}` as WordKey)}</Text>
                <Text variant="meta.footnote" tone="secondary">{w.t(`day.todo.${i.id}Hint` as WordKey)}</Text>
              </View>
              <View style={{ width: iconSize.lg, height: iconSize.lg, borderRadius: radius.full, borderWidth: done ? 0 : borderWidth.hairline, borderColor: dark ? Y.glassLine : colors.border.control, backgroundColor: done ? colors.connection.fill : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {done ? <Icon name="check" size={iconSize.xs} color={neutral.white} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

function StampButton({ year, stamp, size, onPress }: { year: number; stamp: DayStampView | null; size: number; onPress: () => void }) {
  const { w } = useApp();
  const label = stamp ? w.t('day.stampYours', { year: String(year) }) : w.t('day.stampLocked');
  const art = <DayStamp year={year} size={size} locked={!stamp} label={label} />;
  return stamp ? <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID="day-stamp-open">{art}</Pressable> : <View testID="day-stamp-locked">{art}</View>;
}

function Happening({ paused, dark, nav, onPlace }: { paused: readonly string[]; dark: boolean; nav: Navigate; onPlace: (y: number) => void }) {
  const { w } = useApp();
  const all: { part: string; icon: IconName; name: string; hint: WordKey; go: () => void }[] = [
    { part: 'events', icon: 'events', name: 'YuhEvents', hint: 'day.events', go: () => nav.open('world.events') },
    { part: 'learn', icon: 'learn', name: 'YuhLearn', hint: 'day.learn', go: () => nav.open('home.lessons') },
    { part: 'market', icon: 'market', name: 'YuhMarket', hint: 'day.market', go: () => nav.open('discover.market') },
    { part: 'studio', icon: 'studio', name: 'YuhStudio', hint: 'day.studio', go: () => nav.open('discover.post') },
    { part: 'missions', icon: 'mission', name: w.t('day.missions'), hint: 'day.missionsHint', go: () => nav.open('discover.missions') },
    { part: 'live', icon: 'live', name: w.t('day.live'), hint: 'day.liveHint', go: () => nav.open('home.live') },
  ];
  return (
    <View onLayout={(e: LayoutChangeEvent) => onPlace(e.nativeEvent.layout.y)} style={{ flexGrow: 1 }}>
      <Card title={w.t('day.happening')} dark={dark} testID="day-happening">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md }}>
          {all.filter((a) => !paused.includes(a.part)).map((a) => (
            <Pressable key={a.part} accessibilityRole="link" accessibilityLabel={`${a.name}. ${w.t(a.hint)}`} onPress={a.go} testID={`day-go-${a.part}`} style={({ pressed }) => ({ flexGrow: 1, flexShrink: 1, flexBasis: 230, minHeight: touchTarget.comfortable, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs, opacity: pressed ? 0.8 : 1 })}>
              <Tile icon={a.icon} dark={dark} size={touchTarget.comfortable} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text variant="body.primary" style={{ fontWeight: '600' }}>{a.name}</Text>
                <Text variant="meta.footnote" tone="secondary">{w.t(a.hint)}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </Card>
    </View>
  );
}

/** Twi by its own name: the browsers' list calls it Akan, the family it belongs to. */
const helloLanguage = (w: { lang: string; t: (k: WordKey) => string }, lang: string) => (lang === 'tw' ? w.t('day.twi') : languageName(lang, w.lang));
/** Greetings from round the world, said by this device's own voices. */
function Hello({ dark }: { dark: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [none, setNone] = useState<string | null>(null);
  const say = (h: (typeof D.hello)[number]) => {
    const missing = () => {
      const line = w.t('day.helloNone', { language: helloLanguage(w, h.lang) });
      setNone(line);
      AccessibilityInfo.announceForAccessibility(line);
    };
    setNone(null);
    try {
      const voices = speechSynthesis.getVoices();
      // A voice of another language would say it wrongly, so none is used in its place.
      if (voices.length && !voices.some((v) => v.lang.toLowerCase().startsWith(h.lang))) return missing();
      const u = new SpeechSynthesisUtterance(h.say ?? h.words);
      u.lang = h.lang;
      u.onerror = (e) => e.error !== 'canceled' && e.error !== 'interrupted' && missing();
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch {
      missing();
    }
  };
  return (
    <Card title={w.t('day.hello')} end={w.t('day.helloHint')} dark={dark} testID="day-hello">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {D.hello.map((h) => (
          <Pressable key={h.words} accessibilityRole="button" accessibilityLabel={w.t('day.helloSaid', { words: h.words, language: helloLanguage(w, h.lang) })} onPress={() => say(h)} testID={`day-hello-${h.lang}`}
            style={({ pressed }) => [{ minHeight: touchTarget.min, maxWidth: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', columnGap: space.xs, borderRadius: parts.chip.radius, borderWidth: borderWidth.hairline, borderColor: dark ? Y.glassLine : colors.border.subtle, backgroundColor: dark ? Y.glass : colors.background.secondary, paddingHorizontal: parts.chip.paddingInline }, pressStyle(pressed, reduced)]}>
            <Flag code={h.place} size={iconSize.md} />
            <Text variant="body.primary" style={{ fontWeight: '700' }} {...({ lang: h.lang } as object)}>{h.words}</Text>
            <Text variant="meta.footnote" tone="secondary">{helloLanguage(w, h.lang)}</Text>
          </Pressable>
        ))}
      </View>
      {none ? <Text variant="meta.footnote" tone="secondary" testID="day-hello-none">{none}</Text> : null}
    </Card>
  );
}

function Regions({ year, now, dark }: { year: number; now: Date; dark: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }} testID="day-regions">
      {REGIONS.map((r) => {
        const t = regionTime(year, r.zone, now);
        return (
          <View key={r.id} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 170 }}>
            <Card dark={dark}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={{ flexDirection: 'row', paddingStart: space.xs }} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{r.flags.map((c) => <View key={c} style={{ marginStart: -space.xs }}><Flag code={c} size={iconSize.md} ring={dark ? neutral.white : colors.border.control} /></View>)}</View>
                <Text variant="body.primary" style={{ flex: 1, minWidth: 0, fontWeight: '700' }}>{w.t(`day.region.${r.id}.${t}` as WordKey)}</Text>
              </View>
              <Text variant="meta.footnote" tone="secondary">{w.t(`day.regionHint.${t}` as WordKey)}</Text>
            </Card>
          </View>
        );
      })}
    </View>
  );
}

/** What people made and teach around the world today: YuhMarket's shelf and the taster YuhLessons. */
function Shelf({ items, lessons, nav }: { items: string[]; lessons: string[]; nav: Navigate }) {
  const { w } = useApp();
  return (
    <>
      {lessons.length ? <View style={{ gap: space.sm }} testID="day-tasters"><Text variant="heading.card" accessibilityRole="header">{w.t('day.tasters')}</Text>{lessons.map((id) => <LessonCard key={id} id={id} nav={nav} preview />)}</View> : null}
      {items.length ? <View style={{ gap: space.sm }} testID="day-shelf"><Text variant="heading.card" accessibilityRole="header">{w.t('day.shelf')}</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{items.map((id) => <View key={id} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 230 }}><ListingCard id={id} nav={nav} /></View>)}</View></View> : null}
    </>
  );
}

function useCalendar(year: number) {
  const { w } = useApp();
  const [failed, setFailed] = useState(false);
  const add = () => {
    setFailed(false);
    try {
      const url = URL.createObjectURL(new Blob([dayCalendar(year, { title: w.t('day.title'), about: w.t('day.calendarAbout') }, new Date())], { type: 'text/calendar' }));
      void saveFile({ url, name: `yuhshi-day-${year}.ics` });
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setFailed(true);
    }
  };
  return { add, note: failed ? <Text variant="meta.footnote" tone="secondary">{w.t('day.calendarFailed')}</Text> : null };
}

/** The days before: what is left, one reminder if they want it, and what to have ready. */
function Countdown({ at, now, wide, nav, onRemind }: { at: At; now: Date; wide: boolean; nav: Navigate; onRemind: (on: boolean) => void }) {
  const { w, snap } = useApp();
  const { edge, cardPadding, compact } = useSpacing();
  const left = leftUntil(at.startsAt, now);
  const cal = useCalendar(at.year);
  const name = snap.me?.displayName?.split(' ')[0];
  const part = dayPart(timeIn(at.zone, now, w.lang)?.hour ?? 12);
  const remind = at.last?.remind ?? false;
  const two = (n: number) => w.number(n, { minimumIntegerDigits: 2 });
  return (
    <>
      <Text variant="heading.section" style={{ paddingHorizontal: edge }}>{name ? w.t(`home.greeting.${part}` as WordKey, { name }) : w.t(`home.greetingPlain.${part}` as WordKey)}</Text>
      <View style={{ marginHorizontal: edge, borderRadius: parts.card.radius, overflow: 'hidden', padding: cardPadding ?? space.lg, gap: space.md }} {...({ dataSet: { part: 'card' } } as object)} testID="day-countdown">
        <OnVideo>
          <DaySky />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
            <DayGlobe size={wide ? 140 : 92} />
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2 + space.xl, gap: space.xxs }}>
              <Text variant="meta.footnote" color={Y.edge} style={{ fontWeight: '700' }}>{w.t('day.comingUp')}</Text>
              <DayTitle>{w.t('day.title')}</DayTitle>
              <Text variant="body.secondary" tone="secondary">{dateOf(w, at.date)}</Text>
            </View>
          </View>
          <View accessible accessibilityRole="timer" accessibilityLabel={w.t('day.countSaid', { days: w.number(left.days), hours: w.number(left.hours), minutes: w.number(left.minutes) })} style={{ flexDirection: compact ? 'column' : 'row', gap: space.sm, maxWidth: 460 }} testID="day-count">
            {([['days', left.days], ['hours', left.hours], ['minutes', left.minutes]] as const).map(([unit, n]) => (
              // On small screens and large text each unit is one line (the number, then its word), so no word is squeezed into a third of the width and broken.
              <View key={unit} style={compact ? { flexDirection: 'row', alignItems: 'center', gap: space.sm } : { flex: 1, minWidth: 0, gap: space.xxs }}>
                <View style={[{ borderRadius: radius.md, backgroundColor: Y.glass, paddingVertical: space.sm, alignItems: 'center' }, compact ? { paddingHorizontal: space.md, minWidth: space.giant } : null, image(Y.tileImage)]}>
                  <Text variant="heading.section" color={neutral.white} {...({ accessibilityRole: undefined } as object)}>{two(n)}</Text>
                </View>
                <Text variant="meta.footnote" tone="secondary" align={compact ? undefined : 'center'} style={compact ? { flexShrink: 1 } : undefined}>{w.t(`day.${unit}` as WordKey)}</Text>
              </View>
            ))}
          </View>
          <Text variant="body.primary" tone="secondary">{w.t('day.starts')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <DayButton main={!remind} icon={remind ? 'check' : 'notifications'} label={w.t(remind ? 'day.reminding' : 'day.remind')} onPress={() => onRemind(!remind)} testID="day-remind" />
            <DayButton icon="events" label={w.t('day.calendar')} onPress={cal.add} testID="day-calendar" />
          </View>
          {remind ? <Text variant="meta.footnote" tone="secondary" testID="day-reminding">{w.t('day.remindHint')}</Text> : null}
          {cal.note}
        </OnVideo>
      </View>
      <Section title={w.t('day.ready')}>
        <Row icon="translate" title={w.t('day.readyLanguages')} detail={w.t('day.readyLanguagesHint')} onPress={() => nav.open('settings.language')} testID="day-ready-languages" />
        <Row icon="events" title={w.t('day.readyEvents')} detail={w.t('day.readyEventsHint')} onPress={() => nav.open('world.events')} testID="day-ready-events" />
        <Row icon="safety" title={w.t('day.readySafety')} detail={w.t('day.readySafetyHint')} onPress={() => nav.open('settings.safety')} testID="day-ready-safety" />
      </Section>
    </>
  );
}

/** The stamp, the moment it is earned and whenever they look at it again. */
function Stamped({ stamp, onClose }: { stamp: DayStampView; onClose: () => void }) {
  const { w } = useApp();
  const { edge } = useSpacing();
  const { rtl } = useTheme();
  const { width: wide } = useWindowDimensions();
  const [said, setSaid] = useState<'saved' | 'failed' | null>(null);
  const [making, setMaking] = useState(false);
  const facts = { yours: w.country(stamp.yours), theirs: w.country(stamp.theirs) };
  const postcard = async () => {
    if (making) return;
    setMaking(true);
    setSaid(null);
    try {
      const title = w.t('day.titleYear', { year: String(stamp.year) });
      const made = await makePostcard({ year: stamp.year, from: stamp.yours, to: stamp.theirs, fromName: facts.yours, toName: facts.theirs, words: w.t('day.postcardWords'), title, rtl });
      if (!made) throw new Error('no picture');
      const file = new File([made], `yuhshi-day-${stamp.year}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title });
          return;
        } catch (e) {
          // Closed without sharing: nothing went wrong. Anything else: it is saved instead.
          if ((e as Error).name === 'AbortError') return;
        }
      }
      const url = URL.createObjectURL(made);
      await saveFile({ url, name: file.name });
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setSaid('saved');
    } catch {
      setSaid('failed');
    } finally {
      setMaking(false);
    }
  };
  return (
    <OnVideo>
      <View style={{ flex: 1, backgroundColor: Y.sky }}>
        <DaySky rays />
        <KeyboardScroll style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, padding: edge }} testID="day-stamped">
          <View style={{ flexGrow: 1, width: '100%', maxWidth: 480, alignSelf: 'center', gap: space.lg, justifyContent: 'space-between' }}>
            <View style={{ alignItems: 'center', gap: space.md }}>
              <View style={{ alignSelf: 'flex-end' }}>
                <Pressable accessibilityRole="button" accessibilityLabel={w.t('common.close')} onPress={onClose} testID="day-stamped-close" style={{ width: touchTarget.min, height: touchTarget.min, borderRadius: radius.full, backgroundColor: Y.glass, borderWidth: borderWidth.hairline, borderColor: Y.glassLine, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="close" size={iconSize.md} color={neutral.white} />
                </Pressable>
              </View>
              <Text variant="body.secondary" color={Y.edge} align="center" style={{ fontWeight: '700' }}>{w.t('day.stamped')}</Text>
              <DayStamp year={stamp.year} size={Math.min(Y.stamp, wide - edge * 2)} label={w.t('day.stampYours', { year: String(stamp.year) })} />
              <DayTitle align="center">{w.t('day.titleYear', { year: String(stamp.year) })}</DayTitle>
              <Text variant="body.primary" tone="secondary" align="center" testID="day-met">{stamp.with ? w.t('day.met', { name: stamp.with, ...facts }) : w.t('day.metPlain', facts)}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space.sm, borderRadius: parts.chip.radius, backgroundColor: Y.glass, paddingVertical: space.sm, paddingHorizontal: space.md }}>
                <Flag code={stamp.yours} size={iconSize.md} ring={neutral.white} />
                <Text variant="body.primary" style={{ fontWeight: '600' }}>{facts.yours}</Text>
                <Icon name="exchange" size={iconSize.sm} color={neutral.white} />
                <Flag code={stamp.theirs} size={iconSize.md} ring={neutral.white} />
                <Text variant="body.primary" style={{ fontWeight: '600' }}>{facts.theirs}</Text>
              </View>
            </View>
            <View style={{ gap: space.sm }}>
              {said ? <Text variant="body.secondary" align="center" accessibilityLiveRegion="polite" testID="day-postcard-said">{w.t(said === 'saved' ? 'day.postcardSaved' : 'day.postcardFailed')}</Text> : null}
              {web ? <DayButton main icon="share" label={w.t('day.postcard')} onPress={() => void postcard()} testID="day-postcard" /> : null}
              <DayButton icon="forward" label={w.t('day.keepGoing')} onPress={onClose} testID="day-keep-going" />
            </View>
          </View>
        </KeyboardScroll>
      </View>
    </OnVideo>
  );
}

/** The morning after: what they did, who they met, and next year's date. Only they can see it. */
function LookBack({ at, recap, onStamp }: { at: At; recap: DayRecap | null | 'none'; onStamp: () => void }) {
  const { w } = useApp();
  const { edge, cardPadding } = useSpacing();
  const cal = useCalendar(at.next.year);
  const keep = useKeepUpToggle();
  const [keeping, setKeeping] = useState<Record<string, boolean>>({});
  const r = recap === 'none' ? null : recap;
  if (recap === null) return <View style={{ paddingHorizontal: edge }}><Skeleton shape="list" rows={4} /></View>;
  const stamp = r?.stamp ?? at.last?.stamp ?? null;
  return (
    <>
      <Text variant="heading.section" style={{ paddingHorizontal: edge }}>{w.t('day.back')}</Text>
      <View style={{ marginHorizontal: edge, borderRadius: parts.card.radius, overflow: 'hidden', padding: cardPadding ?? space.lg, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }} {...({ dataSet: { part: 'card' } } as object)} testID="day-recap">
        <OnVideo>
          <DaySky />
          {stamp ? <StampButton year={at.year} stamp={stamp} size={104} onPress={onStamp} /> : <DayGlobe size={104} />}
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, gap: space.xs }}>
            <Text variant="meta.footnote" color={Y.edge} style={{ fontWeight: '700' }}>{w.t('day.yourDay')}</Text>
            <Text variant="heading.section">{r?.countries.length ? w.tn('day.metCountries', r.countries.length) : w.t('day.metNobody')}</Text>
            {r?.countries.length ? <View accessible accessibilityLabel={r.countries.map((c) => w.country(c)).join(', ')} style={{ flexDirection: 'row', flexWrap: 'wrap', paddingStart: space.xs }}>{r.countries.map((c) => <View key={c} style={{ marginStart: -space.xs }}><Flag code={c} size={iconSize.md} ring={neutral.white} /></View>)}</View> : null}
          </View>
        </OnVideo>
      </View>
      {r && (r.exchanges || r.phrases) ? (
        <View style={{ paddingHorizontal: edge, gap: space.sm }} testID="day-numbers">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {([['exchanges', r.exchanges], ['countries', r.countries.length], ['phrases', r.phrases]] as const).map(([k, n]) => (
              <View key={k} accessible style={{ flexGrow: 1, flexShrink: 1, flexBasis: 96 }}>
                <Card dark={false}>
                  <Text variant="meta.footnote" tone="secondary">{w.t(`day.${k}` as WordKey)}</Text>
                  <Text variant="data.value">{w.number(n)}</Text>
                </Card>
              </View>
            ))}
          </View>
          <Text variant="meta.footnote" tone="secondary">{w.t('day.numbersPrivate')}</Text>
        </View>
      ) : null}
      {r?.people.length ? (
        <Section title={w.t('day.keepUp')} hint={w.t('day.keepUpHint')}>
          {r.people.map((p) => {
            const name = p.name ?? p.username ?? w.t('video.someone');
            const on = keeping[p.userId] ?? p.keepingUp;
            const place = [p.country ? w.country(p.country) : null, p.minutes ? w.t('day.minutes.met', { n: w.number(p.minutes) }) : null].filter(Boolean).join(' · ');
            return (
              <Row
                key={p.userId}
                leading={<View><PersonDoor person={p} name={name} inside><Avatar name={name} hue={threadHue(p.userId)} size={40} /></PersonDoor>{p.country ? <View style={{ position: 'absolute', end: -space.xxs, bottom: -space.xxs }}><Flag code={p.country} size={iconSize.xs} ring={neutral.white} /></View> : null}</View>}
                title={name}
                detail={place || undefined}
                trailing={<Button size="sm" variant="primary" selected={on} icon={on ? 'check' : 'add'} label={w.t(on ? 'video.rail.keeping' : 'video.rail.keepUp')} accessibilityLabel={w.t(on ? 'video.keepingUpName' : 'video.keepUpWith', { name })} onPress={() => keep.toggle(p.userId, name, !on, (v) => setKeeping((k) => ({ ...k, [p.userId]: v })))} testID={`day-keep-${p.userId}`} />}
                testID={`day-person-${p.userId}`}
              />
            );
          })}
        </Section>
      ) : null}
      <Section title={w.t('day.next')}>
        <Row icon="sunrise" title={w.t('day.nextHint', { date: dateOf(w, at.next.date) })} trailing={<Button size="sm" variant="secondary" icon="events" label={w.t('day.calendar')} onPress={cal.add} testID="day-calendar-next" />} testID="day-next" />
      </Section>
      {cal.note ? <View style={{ paddingHorizontal: edge }}>{cal.note}</View> : null}
    </>
  );
}

export function YuhshiDay({ nav }: { nav: Navigate }) {
  const { w, session, snap, country } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const [now, setNow] = useState(() => new Date());
  const [last, setLast] = useState<DayState | null>(null);
  const [recap, setRecap] = useState<DayRecap | null | 'none'>(null);
  const [shelf, setShelf] = useState<{ items: string[]; lessons: string[] }>({ items: [], lessons: [] });
  const [offline, setOffline] = useState(false);
  // YuhShi couldn't answer though the phone is online: said as it is.
  const [down, setDown] = useState(false);
  const [showing, setShowing] = useState(false);
  const [width, setWidth] = useState(0);
  const scroller = useRef<{ scrollTo?: (o: { y: number; animated?: boolean }) => void } | null>(null);
  const happening = useRef(0);
  const at = dayNow(now, last);
  const { phase, year } = at;

  const load = useCallback(async () => {
    const zone = dayNow(new Date(), null).zone;
    const r = await session.api.get<DayState>(`/v1/day?tz=${encodeURIComponent(zone)}`);
    setOffline(!r.ok);
    setDown(!r.ok && r.kind !== 'offline');
    if (r.ok) {
      setLast(r.data);
      void session.keep('day', r.data);
      if (r.data.stamp && ['on', 'after'].includes(dayNow(new Date(), r.data).phase)) {
        // The first time it is seen, it opens by itself.
        const seen = await session.kept<number>('day-stamp-seen');
        if (seen !== r.data.stamp.year) {
          void session.keep('day-stamp-seen', r.data.stamp.year);
          setShowing(true);
        }
      }
      return;
    }
    const kept = await session.kept<DayState>('day');
    if (kept) setLast((x) => x ?? kept);
  }, [session]);
  // The clock moves the countdown; the server is asked on opening, when the phase changes and after anything is sent.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => void load(), [load, phase, snap.connection, snap.outbox.waiting]);
  useEffect(() => {
    if (phase !== 'on') return;
    const t = setInterval(() => void load(), 60_000);
    void session.api.get<{ items: string[]; lessons: string[] }>('/v1/day/shelf').then((r) => r.ok && setShelf(r.data));
    return () => clearInterval(t);
  }, [phase, load, session, last?.timeZone]);
  useEffect(() => {
    if (phase !== 'after') return;
    void session.api.get<DayRecap>('/v1/day/recap').then(async (r) => {
      if (r.ok) {
        setRecap(r.data);
        void session.keep('day-recap', r.data);
        return;
      }
      const kept = await session.kept<DayRecap>('day-recap');
      setRecap(kept?.year === year ? kept : 'none');
    });
  }, [phase, year, session]);

  const stamp = at.last?.stamp ?? null;
  if (showing && stamp) return <Stamped stamp={stamp} onClose={() => setShowing(false)} />;

  const remind = async (on: boolean) => {
    setLast((x) => (x ? { ...x, remind: on } : x));
    const r = await session.api.post<{ remind: boolean }>('/v1/day/remind', { on });
    if (!r.ok) {
      setLast((x) => (x ? { ...x, remind: !on } : x));
      setOffline(true);
    }
  };
  const paused = at.last?.paused ?? [];
  const wide = width >= Y.twoColumns;
  const beside = width >= Y.sideBySide;
  const on = phase === 'on';
  // On phones and tablets the Day itself is all night sky; on computers its first card is, on the person's own theme.
  const dark = on && !wide;
  const left = leftUntil(at.endsAt, now);
  const leftWords = { hours: w.number(left.days * 24 + left.hours), minutes: w.number(left.minutes) };
  const notes = (
    <>
      {offline ? <Banner tone="info" icon="offline" message={w.t(down ? 'day.down' : 'day.offline')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="day-offline" /> : null}
      {snap.me && !snap.me.ageChecked ? <Banner tone="info" icon="safety" message={w.t('day.age')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="day-age" /> : null}
      {on && paused.length ? <Banner tone="info" icon="safety" message={w.t('day.paused', { parts: paused.map((p) => w.t(`day.part.${p}` as WordKey)).join(', ') })} testID="day-paused" /> : null}
    </>
  );
  const buttons = (
    <View style={{ flexDirection: beside ? 'row' : 'column', flexWrap: beside ? 'wrap' : 'nowrap', gap: space.sm }}>
      {paused.includes('exchange') ? null : <DayButton main icon="exchange" label={w.t('day.exchange')} onPress={() => nav.open('world.yuhshi')} testID="day-exchange" />}
      <DayButton icon="events" label={w.t('day.see')} onPress={() => scroller.current?.scrollTo?.({ y: happening.current, animated: false })} testID="day-see" />
    </View>
  );
  const yours = <YourDay at={at} dark={dark} left={wide ? (country ? w.t('day.leftIn', { ...leftWords, country: w.country(country) }) : w.t('day.left', leftWords)) : null} stamp={stamp} onStamp={() => setShowing(true)} nav={nav} />;
  const what = (offset: () => number) => <Happening paused={paused} dark={dark} nav={nav} onPlace={(y) => { happening.current = y + offset(); }} />;
  const travel = <Card title={w.t('day.joining')} dark={dark} testID="day-joining"><Text variant="body.secondary" tone="secondary">{w.t('day.joiningHint', { hours: w.number(D.world.hours) })}</Text><Travel at={at} now={now} country={country} flags /></Card>;

  const phone = (
    <View style={{ gap: space.md, paddingHorizontal: edge }}>
      <View style={{ flexDirection: beside ? 'row' : 'column', alignItems: 'center', gap: space.md }}>
        {beside ? null : <Text variant="body.secondary" tone="secondary" align="center">{country ? w.t('day.in', { country: w.country(country) }) : w.t('day.inPlain')}</Text>}
        <View style={beside ? { order: 2 } as object : null}>
          <DayGlobe size={Math.min(Y.globeSize, Math.max(120, width - edge * 2))} label={w.t('day.globe')} />
          <View style={{ position: 'absolute', end: 0, bottom: 0 }}>{paused.includes('stamp') && !stamp ? null : <StampButton year={year} stamp={stamp} size={Y.stampSmall} onPress={() => setShowing(true)} />}</View>
        </View>
        <View style={{ gap: space.sm, ...(beside ? { flex: 1, minWidth: 0 } : { alignItems: 'center' }) }}>
          {beside ? <Text variant="body.secondary" color={Y.edge} style={{ fontWeight: '700' }}>{country ? w.t('day.in', { country: w.country(country) }) : w.t('day.inPlain')}</Text> : null}
          <DayTitle big align={beside ? undefined : 'center'}>{w.t('day.title')}</DayTitle>
          <Text variant="body.primary" align={beside ? 'auto' : 'center'}>{w.t('day.promise')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: space.sm, borderRadius: parts.card.radius, backgroundColor: beside ? 'transparent' : Y.glass, paddingVertical: space.sm, paddingHorizontal: beside ? 0 : space.md, alignSelf: beside ? 'flex-start' : 'center' }} testID="day-left">
            <Icon name="sunrise" size={iconSize.sm} color={neutral.white} />
            <Text variant="body.secondary" align="center" style={{ fontWeight: '600' }}>{dateOf(w, at.date)}</Text>
            <Text variant="body.secondary" align="center" style={{ fontWeight: '700' }}>{w.t('day.left', leftWords)}</Text>
          </View>
        </View>
      </View>
      {buttons}
      {notes}
      <View style={{ flexDirection: beside ? 'row' : 'column', gap: space.md }}>
        {(beside ? [yours, travel] : [travel, yours]).map((c, i) => <View key={i} style={beside ? { flex: 1, minWidth: 0 } : null}>{c}</View>)}
      </View>
      {what(() => 0)}
      <Hello dark={dark} />
      <Regions year={year} now={now} dark={dark} />
      <Shelf {...shelf} nav={nav} />
    </View>
  );
  const desk = (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.lg, paddingHorizontal: edge }}>
      <View style={{ flex: 1.8, minWidth: 0, gap: space.lg }}>
        <View style={{ minHeight: Y.heroMin, borderRadius: parts.card.radius, overflow: 'hidden', padding: space.xl }} testID="day-hero">
          <OnVideo>
            <DaySky />
            <View style={{ position: 'absolute', end: -space.giant, top: space.xl }}><DayGlobe size={380} label={w.t('day.globe')} /></View>
            <View style={{ maxWidth: 380, gap: space.md }}>
              <Text variant="body.secondary" color={Y.edge} style={{ fontWeight: '700' }}>{w.t('day.today', { date: dateOf(w, at.date) })}</Text>
              <DayTitle big>{w.t('day.title')}</DayTitle>
              <Text variant="body.primary">{w.t('day.promise')}</Text>
              <View style={{ alignItems: 'flex-start', gap: space.sm }}>{paused.includes('exchange') ? null : <DayButton main icon="exchange" label={w.t('day.exchange')} onPress={() => nav.open('world.yuhshi')} testID="day-exchange" />}<DayButton icon="events" label={w.t('day.see')} onPress={() => nav.open('world.events')} testID="day-see" /></View>
              <Travel at={at} now={now} country={country} flags={false} />
            </View>
          </OnVideo>
        </View>
        <Regions year={year} now={now} dark={dark} />
        <Hello dark={dark} />
        <Shelf {...shelf} nav={nav} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space.lg }}>
        {notes}
        {yours}
        {what(() => 0)}
      </View>
    </View>
  );
  const page = (
    <View style={{ flex: 1, backgroundColor: dark ? Y.sky : colors.background.canvas }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {dark ? <DaySky /> : null}
      <KeyboardScroll ref={scroller as never} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingVertical: edge }} testID="screen-day.home">
        <View style={{ width: '100%', maxWidth: on && wide ? 1080 : on ? 820 : 720, alignSelf: 'center', gap: parts.page.sectionGap }}>
          {!width ? null : on ? (wide ? desk : phone) : (
            <>
              {offline || (snap.me && !snap.me.ageChecked) ? <View style={{ paddingHorizontal: edge, gap: space.sm }}>{notes}</View> : null}
              {phase === 'after' ? <LookBack at={at} recap={recap} onStamp={() => setShowing(true)} /> : <Countdown at={at} now={now} wide={beside} nav={nav} onRemind={(v) => void remind(v)} />}
            </>
          )}
        </View>
      </KeyboardScroll>
    </View>
  );
  return dark ? <OnVideo>{page}</OnVideo> : page;
}
