/**
 * Culture days (registers/culture-days.v1.json): the days a place keeps as its own, on its YuhAtlas page, and the next
 * ones around the world in YuhRoots. What each means, and what people say that day. All of it is on the device. YuhShi
 * never asks or guesses which days someone keeps.
 */
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { places } from '@yuhshi/registers';
import { addDays, cultureDaysAhead, cultureDaysBetween, dateIn, type CultureDayAt } from '@yuhshi/registers/culture-days';
import { iconSize, space } from '@yuhshi/tokens';
import { Button, Flag, Row, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { languageLabel } from '../lists';
import type { Navigate } from '../screens/Shell';
import { requestWatch } from '../viewer-bus';
import { AppSheet } from './AppSheet';
import { Section } from './Chrome';
import { facts } from './LessonCard';

const FIRST = 3;
const AROUND = { days: 14, most: 5 };
type W = ReturnType<typeof useApp>['w'];
const zoneOf = (code: string) => places.find((p) => p.code === code)?.timeZones[0];
const canSpeak = Platform.OS === 'web' && typeof globalThis !== 'undefined' && 'speechSynthesis' in globalThis;
function speak(words: string, lang: string) {
  try {
    const u = new SpeechSynthesisUtterance(words);
    u.lang = lang;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch {
    // The device has no voice for it: nothing is said, nothing breaks.
  }
}
/** "Today", "Tomorrow" or "Saturday 6 March 2027": the calendar day itself, the same for every reader. */
function dateSaid(w: W, date: string, today: string): string {
  if (date === today) return w.t('cultureDays.ui.today');
  if (date === addDays(today, 1)) return w.t('cultureDays.ui.tomorrow');
  return w.date(`${date}T12:00:00Z`, { weekday: 'short', day: 'numeric', month: 'long', ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}
const titleOf = (w: W, x: CultureDayAt) => w.t(`cultureDays.${x.day.words}` as WordKey);

/** Kept up to date over midnight while the page stays open. */
function useToday(zone: string | undefined): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return dateIn(zone, now);
}

function DaySheet({ x, place, today, nav, onClose }: { x: CultureDayAt | null; place: string | null; today: string; nav: Navigate; onClose: () => void }) {
  const { w } = useApp();
  const at = place ?? x?.day.places[0] ?? null;
  const others = x ? x.day.places.filter((c) => c !== place).map((c) => w.country(c)).sort((a, b) => a.localeCompare(b, w.lang)) : [];
  // Never how many places: a few names, and more.
  const list = others.slice(0, 8).join(w.lang === 'ar' ? '، ' : ', ');
  return (
    <AppSheet open={Boolean(x)} title={x ? titleOf(w, x) : ''} onClose={onClose} testID="culture-day-sheet">
      {x && at ? (
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary" testID="culture-day-when">{facts([dateSaid(w, x.date, today), place ? w.country(place) : null])}</Text>
          <Text variant="body.primary" testID="culture-day-about">{w.t(`cultureDays.${x.day.words}.about` as WordKey, { country: w.country(at) })}</Text>
          {x.day.say ? (
            <View style={{ gap: space.xs }}>
              <Text variant="meta.footnote" tone="secondary">{w.t('cultureDays.ui.people', { language: languageLabel(x.day.say.lang, w.lang) })}</Text>
              {/* The words keep their own direction and stand where the reader's line begins. */}
              <View style={{ alignItems: 'flex-start' }}><Text variant="heading.card" {...({ dir: 'auto', lang: x.day.say.lang } as object)} testID="culture-day-say">{x.day.say.words}</Text></View>
              {canSpeak ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="sound" label={w.t('home.hear')} onPress={() => speak(x.day.say!.words, x.day.say!.lang)} testID="culture-day-hear" /></View> : null}
            </View>
          ) : null}
          {others.length ? (
            <View style={{ gap: space.xs }}>
              <Text variant="meta.footnote" tone="secondary">{w.t('cultureDays.ui.places')}</Text>
              <Text variant="body.primary" testID="culture-day-places">{others.length > 8 ? w.t('cultureDays.ui.andMore', { list }) : list}</Text>
            </View>
          ) : null}
          {x.day.mayMove ? <Text variant="meta.footnote" tone="secondary" testID="culture-day-moves">{w.t('cultureDays.ui.mayMove')}</Text> : null}
          {place ? <Button
            fullWidth
            variant="secondary"
            icon="play"
            label={w.t('cultureDays.ui.videos', { country: w.country(at) })}
            onPress={() => {
              onClose();
              requestWatch({ kind: 'country', country: at });
              nav.switchTo('discover');
            }}
            testID="culture-day-videos"
          /> : null}
          <Button fullWidth variant="ghost" icon="edit" label={w.t('cultureDays.ui.wrong')} onPress={() => { onClose(); nav.feedback(); }} testID="culture-day-wrong" />
        </View>
      ) : null}
    </AppSheet>
  );
}

/** A place's own days on its YuhAtlas page, the next one first. Nothing where none is written yet. */
export function CultureDays({ place, nav }: { place: string; nav: Navigate }) {
  const { w } = useApp();
  const today = useToday(zoneOf(place));
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<CultureDayAt | null>(null);
  const days = cultureDaysAhead(place, today);
  if (!days.length) return null;
  const shown = all || days.length <= FIRST + 1 ? days : days.slice(0, FIRST);
  return (
    <>
      <Section title={w.t('cultureDays.ui.title')}>
        {shown.map((x) => <Row key={x.day.id} icon="events" title={titleOf(w, x)} detail={dateSaid(w, x.date, today)} onPress={() => setOpen(x)} testID={`culture-day-${x.day.id}`} />)}
        {shown.length < days.length ? <Row icon="more" title={w.t('cultureDays.ui.more')} onPress={() => setAll(true)} action testID="culture-days-more" /> : null}
      </Section>
      <DaySheet x={open} place={place} today={today} nav={nav} onClose={() => setOpen(null)} />
    </>
  );
}

/** The next culture days anywhere, in YuhRoots: by date alone, never by size or how many people keep them. */
export function CultureDaysAround({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  const today = useToday(undefined);
  const [open, setOpen] = useState<CultureDayAt | null>(null);
  const days = cultureDaysBetween(today, addDays(today, AROUND.days)).slice(0, AROUND.most);
  if (!days.length) return null;
  const where = (x: CultureDayAt) => (x.day.places.length > 3 ? null : x.day.places.map((c) => w.country(c)).join(', '));
  return (
    <>
      <Section title={w.t('cultureDays.ui.around')} hint={w.t('cultureDays.ui.aroundHint')}>
        {days.map((x) => <Row key={`${x.day.id}-${x.date}`} {...(x.day.places.length === 1 ? { leading: <Flag code={x.day.places[0]!} size={iconSize.md} /> } : { icon: 'events' as const })} title={titleOf(w, x)} detail={facts([where(x), dateSaid(w, x.date, today)])} onPress={() => setOpen(x)} testID={`around-day-${x.day.id}`} />)}
      </Section>
      <DaySheet x={open} place={open?.day.places.length === 1 ? open.day.places[0]! : null} today={today} nav={nav} onClose={() => setOpen(null)} />
    </>
  );
}
