/**
 * A YuhLesson as a card, for anywhere in YuhShi (the M4 door of claude/build-split-m1-m5.md): give it the lesson's ID
 * and the screen's `nav`; it reads the rest itself and draws nothing when the reader may not see the lesson. YuhLearn's
 * own lists hand it what they already have (`lesson`). A tap opens the lesson. No counts, ever.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { PixelRatio, Pressable, useWindowDimensions, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { brand, cinemaDark, iconSize, neutral, parts, radius, space } from '@yuhshi/tokens';
import { Flag, Icon, pressStyle, Skeleton, Text, useReducedMotion, useTheme, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { useLocalPrice } from '../local-price';
import { isolate } from '../text-breaks';
import { languageName } from './HopChoices';
import { PictureImage } from './Still';
import { clock } from './LessonPlayer';
import { openLesson, type LessonCardView, type Teacher } from '../learn-bus';
import type { Navigate } from '../screens/Shell';

/** Short facts on one line, each kept in its own direction, so Arabic, Latin names and numbers never mix. */
export const facts = (list: ReadonlyArray<string | null | undefined | false>) => list.filter(Boolean).map((x) => isolate(x as string)).join(' · ');

export const teacherName = (w: { t: (k: WordKey) => string }, t: Teacher | null) => t?.displayName ?? (t?.username ? `@${t.username}` : w.t('video.someone'));

/** A price as the person who teaches or hosts set it, in US dollars. */
export function useDollars() {
  const { w } = useApp();
  return (cents: number) => w.number(cents / 100, { style: 'currency', currency: 'USD', minimumFractionDigits: cents % 100 ? 2 : 0 });
}
/** A price in the money the reader pays in, as the checkout will say it; the person who teaches or hosts sees the dollars they set. */
export function usePrice() {
  const [dollars, local] = [useDollars(), useLocalPrice()];
  return (cents: number, own = false) => (own ? dollars(cents) : local(cents));
}

/** A YuhLesson's picture. */
export const stillPath = (id: string) => `/v1/learn/lessons/${id}/still`;

/** The average as words and a star, only once the server gives one (5 people have rated). */
export function Stars({ average, testID }: { average: number | null; testID?: string }) {
  const { w } = useApp();
  if (average === null) return null;
  const n = w.number(average, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return <Text variant="meta.footnote" tone="secondary" accessibilityLabel={w.t('learn.starsSaid', { n })} testID={testID}>{`★ ${n}`}</Text>;
}

/** The shape a lesson, a course and an experience share in a list: a 16:9 picture beside the words, stacked where room is short. */
export function LearnCard({ picture, icon = 'learn', tint, corner, progress, title, by, details, rating, note, locked = false, label, onPress, testID }: { /** The picture's address on YuhShi's server. */ picture: string | null; /** Drawn while there is no picture. */ icon?: IconName; tint?: string | null; corner: string; progress: number; title: string; by: Teacher | null; details: string; rating: number | null; note?: ReactNode; locked?: boolean; label: string; onPress?: () => void; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [room, setRoom] = useState(0);
  // Before the card has been measured, the window's own width decides: on a small window the card is stacked from its
  // first frame, so its words are never squeezed beside the picture for a moment and then jump (seen in CI at 360 px, 200% text).
  const { width: windowWidth } = useWindowDimensions();
  const stacked = (room > 0 ? room : windowWidth) < parts.learn.stackBelow || PixelRatio.getFontScale() > 1.4;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!onPress}
      onPress={onPress}
      onLayout={(e) => setRoom(e.nativeEvent.layout.width)}
      style={({ pressed }) => [{ flexDirection: stacked ? 'column' : 'row', gap: space.md, paddingVertical: space.sm }, pressStyle(pressed, reduced)]}
      testID={testID}
    >
      <View style={{ width: stacked ? '100%' : parts.learn.thumb, aspectRatio: 16 / 9, alignSelf: 'flex-start', borderRadius: parts.learn.thumbRadius, overflow: 'hidden', backgroundColor: tint ?? colors.background.card, ...(picture ? {} : { borderWidth: parts.card.border, borderColor: colors.border.subtle }), alignItems: 'center', justifyContent: 'center' }}>
        {picture ? <PictureImage path={picture} /> : <Icon name={icon} size={iconSize.lg} color={colors.text.secondary} />}
        {locked ? <View style={{ padding: space.xs, borderRadius: radius.full, backgroundColor: cinemaDark.glassSolid }}><Icon name="lock" size={iconSize.sm} color={neutral.white} /></View> : null}
        <View style={{ position: 'absolute', end: space.xs, bottom: space.xs + (progress > 0 ? parts.learn.progress : 0), borderRadius: radius.sm, paddingHorizontal: space.xs, backgroundColor: cinemaDark.glassSolid }}>
          <Text variant="meta.footnote" color={neutral.white}>{corner}</Text>
        </View>
        {progress > 0 ? (
          <View aria-hidden style={{ position: 'absolute', start: 0, end: 0, bottom: 0, height: parts.learn.progress, backgroundColor: cinemaDark.glass }}>
            <View style={{ width: `${Math.round(Math.min(1, progress) * 100)}%`, height: parts.learn.progress, backgroundColor: brand.human }} />
          </View>
        ) : null}
      </View>
      <View style={{ flex: stacked ? undefined : 1, minWidth: 0, gap: space.xxs }}>
        <Text variant="body.primary" numberOfLines={3} style={{ fontWeight: '600' }} {...({ dir: 'auto' } as object)}>{title}</Text>
        {by ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
            <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{teacherName(w, by)}</Text>
            {by.country ? <Flag code={by.country} size={iconSize.xs} /> : null}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs }}>
          <Text variant="meta.footnote" tone="secondary">{details}</Text>
          <Stars average={rating} />
        </View>
        {note}
      </View>
    </Pressable>
  );
}

export function LessonCard({ id, nav, lesson: given, preview = false, locked = false, onPress, testID }: { id: string; nav: Navigate; lesson?: LessonCardView; /** The free lesson of a paid course. */ preview?: boolean; /** In a course the reader does not have. */ locked?: boolean; onPress?: () => void; testID?: string }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const [read, setRead] = useState<LessonCardView | null | 'none'>(null);
  useEffect(() => {
    if (given) return;
    let live = true;
    setRead(null);
    void session.api.get<{ lesson: LessonCardView }>(`/v1/learn/lessons/${id}/card`).then((r) => live && setRead(r.ok ? r.data.lesson : 'none'));
    return () => { live = false; };
  }, [id, given, session]);
  const l = given ?? read;
  if (l === 'none') return null;
  if (!l) return <Skeleton shape="list" rows={1} />;
  const title = l.title ?? w.t('learn.untitled');
  const details = facts([l.steps > 1 ? w.tn('learn.steps', l.steps) : null, l.teaches ? w.t('learn.learnLanguage', { language: isolate(languageName(l.teaches, w.lang)) }) : w.t(`learn.subject.${l.subject}` as WordKey), l.level === 'any' ? null : w.t(`learn.level.${l.level}` as WordKey), l.language ? languageName(l.language, w.lang) : null]);
  const state = l.progress?.finished ? 'finished' : l.progress && l.progress.at > 0 ? 'started' : null;
  const note = l.status ? w.t(l.status === 'removed' ? 'learn.removed' : 'learn.checking') : locked ? w.t('learn.inCourseOnly') : preview ? w.t('learn.freePreview') : state === 'finished' ? w.t('learn.finished') : null;
  return (
    <LearnCard
      picture={l.still ? stillPath(l.id) : null}
      tint={l.tint}
      corner={clock(l.seconds)}
      progress={state === 'finished' ? 1 : state ? l.progress!.at / Math.max(1, l.seconds) : 0}
      title={title}
      by={l.youTeach ? null : l.teacher}
      details={details}
      rating={l.rating}
      locked={locked}
      note={note ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          {state === 'finished' && !locked ? <Icon name="check" size={iconSize.xs} color={colors.state.success.text} /> : null}
          <Text variant="meta.footnote" color={preview || state === 'finished' ? colors.state.success.text : colors.text.secondary}>{note}</Text>
        </View>
      ) : null}
      label={[title, l.teacher ? teacherName(w, l.teacher) : null, clock(l.seconds), details, note].filter(Boolean).join('. ')}
      onPress={locked ? undefined : (onPress ?? (() => openLesson(nav, l.id)))}
      testID={testID ?? `lesson-${l.id}`}
    />
  );
}
