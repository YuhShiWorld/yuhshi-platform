/**
 * A video's title over the video and its details (registers/video.v1.json details; owner, 2026-12-11: "Use same Title
 * minimalistic style ... which gets expanded when clicked, it expands showing the full details ... make something
 * unique to YuhShi"). Over the video: one calm line, the title (or the description's start), shortened at a whole
 * word with … and never cut mid-letter. A tap opens the details: the whole title, the Hashtags section (at most 5,
 * never mixed into the words), the creator, one minimal row of YuhLike, YuhViews and YuhDate (owner, 2026-12-11:
 * "Make it minimal like YouTube with Like, Views and Date ... then Comment at the Comment area"), the full description
 * and what the video is about. Everyone sees words and a mineral in that row (the Hybrid Public Engagement System,
 * owner 2026-12-11); the numbers are the creator's alone, each from 5 and never who. The YuhComment word sits beside
 * the YuhComments panel's title, not here. The same row on phones, tablets and the web; at large text a column moves
 * under the others rather than cut a word.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { wordStrength, type Levels, type WordKind } from '@yuhshi/registers/engagement';
import { Pressable, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { hashtagOf, topicKey, topicName } from '@yuhshi/registers/topics';
import { trackLine } from '@yuhshi/registers/music';
import { video, type Captions } from '@yuhshi/registers/video';
import { iconSize, parts, space, touchTarget } from '@yuhshi/tokens';
import { Button, EngagementWord, Flag, handleText, Icon, Mineral, Text, engagementTint, useTheme, withAlpha, type IconName, SearchChips, type SearchChip } from '@yuhshi/ui';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import { languageLabel } from '../lists';
import { MentionText } from './Mentions';
import { KeepUpUndo, useKeepUpToggle } from './KeepUp';
import { KeepUpThing } from './ThingAlerts';

type Variant = 'body.primary' | 'body.secondary';

/** The words that fit on one line: whole words only, with … when some are left (never a cut letter). */
export function shortLine(words: readonly string[], n: number): string {
  return n >= words.length ? words.join(' ') : `${words.slice(0, Math.max(1, n)).join(' ')} …`;
}

/**
 * The title over the video (the title, or the description's start): measured with hidden copies, so the shown words
 * always fit `lines` lines at any width and text size. One very long word may take another line rather than be cut.
 * Over a playing video it is two lines with "… more" (NEW UPDATE, 2026-12-22, Facebook's Reels): the first tap opens
 * the whole caption in place, the next opens the details. With nothing left out, a tap opens the details at once.
 */
export function TitleLine({ text, color, variant = 'body.secondary', style, onPress, lines = 1, expands = false, tight = false, testID = 'video-title' }: { text: string; color: string; variant?: Variant; style?: object; onPress: () => void; lines?: number; expands?: boolean; /** Over a video: only as tall as its words, the touch area reaching past them. */ tight?: boolean; testID?: string }) {
  const { w } = useApp();
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const [width, setWidth] = useState(0);
  const [line, setLine] = useState(0);
  const [open, setOpen] = useState(false);
  const more = expands ? w.t('watchPage.moreShort') : null;
  // Binary search over how many words fit, trying them all first: `lo` fits (or is the one word that must show),
  // `hi` is the fewest known not to fit.
  const fresh = () => ({ lo: 1, hi: words.length + 1, done: words.length <= 1 });
  const [search, setSearch] = useState(fresh);
  useEffect(() => setSearch(fresh()), [words, width, line, lines]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setOpen(false), [text]);
  const trying = search.done ? null : search.hi === words.length + 1 ? words.length : Math.floor((search.lo + search.hi) / 2);
  const measured = (e: LayoutChangeEvent) => {
    if (search.done || !line || trying === null) return;
    const fits = e.nativeEvent.layout.height <= line * (lines + 0.5);
    setSearch((s) => {
      const lo = fits ? Math.max(s.lo, trying) : s.lo;
      const hi = fits ? s.hi : Math.min(s.hi, trying);
      return { lo, hi, done: lo === words.length || hi - lo <= 1 };
    });
  };
  const cut = search.done && search.lo < words.length;
  const words$ = (n: number) => {
    const short = shortLine(words, n);
    // "… more" in bold where words are left out (the "…" stays part of the words).
    return more && n < words.length ? <>{short} <Text variant={variant} color={color} style={[style, { fontWeight: '700' }]}>{more}</Text></> : short;
  };
  const shown = open ? text : search.done ? words$(search.lo) : text;
  const hide = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityHint={expands && cut && !open ? w.t('details.showAll') : w.t('details.open')}
      accessibilityState={expands && cut ? { expanded: open } : undefined}
      onPress={() => (expands && cut && !open ? setOpen(true) : onPress())}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      hitSlop={tight ? space.sm : undefined}
      style={({ pressed }) => ({ alignSelf: 'stretch', minHeight: tight ? 0 : touchTarget.min - space.md, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
      testID={testID}
    >
      <Text variant={variant} color={color} style={[style, { opacity: !search.done && line ? 0 : 1 }]} testID={`${testID}-text`}>{shown}</Text>
      {/* Hidden copies: one line's height, and the words being tried; never read or seen. */}
      <View pointerEvents="none" style={{ position: 'absolute', start: 0, end: 0, top: 0, opacity: 0 }} {...hide}>
        <Text variant={variant} style={style} onLayout={(e) => setLine(e.nativeEvent.layout.height)}>{'Ag'}</Text>
      </View>
      {trying !== null && width ? (
        <View pointerEvents="none" style={{ position: 'absolute', start: 0, end: 0, top: 0, opacity: 0 }} {...hide}>
          <Text key={trying} variant={variant} style={style} onLayout={measured}>{words$(trying)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export type DetailsCreator = { userId: string; name: string; username: string | null; country: string | null };

export type VideoDetailsProps = {
  /** The video, with music in it: its partner track's name and credit are asked for (registers/music.v1.json). */
  videoId?: string;
  music?: boolean;
  title: string | null;
  description: string | null;
  links?: Record<string, string>;
  hashtags: readonly string[];
  topic: string | null;
  creator: DetailsCreator | null;
  /** The viewer's own video: their private totals show, and Edit. */
  own: boolean;
  keeping: boolean;
  onKeeping: (on: boolean) => void;
  country: string | null;
  language: string | null;
  captions: Captions | null;
  /** "YuhGlints (Short Videos)" and its length, already worded. */
  format: string;
  seconds: number;
  /** Where it was cut from, already worded ("From a YuhHop"), with its countries. */
  source: { label: string; countries: readonly string[] } | null;
  postedAt: string | null;
  /** The viewer's own reaction, already worded, or null. */
  reaction: string | null;
  onReact: () => void;
  totals?: { reactions: number | null; views?: number | null; comments?: number | null; commentPeople?: number | null } | null;
  /** What everyone sees: the words and the mineral (ids from the server, never numbers). */
  engagement?: Levels | null;
  /** The creator's own videos as search chips, under the creator (owner, 2026-12-17). */
  searches?: readonly SearchChip[];
  onEdit?: () => void;
};

/**
 * One column of the minimal row, like YouTube's details: what it shows on top (a word, a mineral, a date or the
 * creator's number) and a small caption under it. Columns share the row equally and, at large text, move under each
 * other rather than cut a word. One spoken line per column ("YuhViews: Gold"); the parts inside are not read again.
 */
function Stat({ top, caption, label, onPress, testID }: { top: ReactNode; caption: ReactNode; label: string; onPress?: (() => void) | undefined; testID: string }) {
  const box = { flexGrow: 1, flexShrink: 1, flexBasis: 96, minHeight: touchTarget.min, alignItems: 'center' as const, justifyContent: 'center' as const, gap: space.xxs, paddingVertical: space.xs };
  const quiet = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };
  const body = (
    <View {...quiet} style={{ alignItems: 'center', gap: space.xxs, maxWidth: '100%' }}>
      {top}
      {caption}
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [box, { opacity: pressed ? 0.7 : 1 }]} testID={testID}>{body}</Pressable>
  ) : (
    <View accessible accessibilityLabel={label} style={box} testID={testID}>{body}</View>
  );
}

/** The small caption text under a column: its detail, or the year before the YuhDate word. */
function Caption({ children, testID }: { children: ReactNode; testID?: string }) {
  return <Text variant="meta.footnote" tone="secondary" align="center" testID={testID}>{children}</Text>;
}

/**
 * A column's main line (owner, 2026-12-22: "icon then name should be the main while the details are under"): its YuhShi
 * icon in the system's colour and its Yuh name, the same size in all three columns so they read as one even row.
 */
function StatName({ icon, color, name, testID }: { icon: IconName; color: string; name: string; testID: string }) {
  const { fontScale } = useWindowDimensions();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: space.xs }} testID={testID}>
      <Icon name={icon} size={Math.round(iconSize.sm * fontScale)} color={color} />
      <Text variant="body.secondary" align="center" style={{ fontWeight: '700' }}>{name}</Text>
    </View>
  );
}

/** A labelled line in About this video: the label over its value, the value never cut. */
function Fact({ label, value, leading, trailing, testID }: { label: string; value: string; leading?: ReactNode; /** A button that belongs to this fact: beside it, under it where the words are large. */ trailing?: ReactNode; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, rowGap: space.sm, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border.subtle }}>
      {/* The words are read as one line; a button beside them stays its own. */}
      <View accessible accessibilityLabel={`${label}: ${value}`} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 140, flexDirection: 'row', alignItems: 'center', gap: space.md }} testID={testID}>
        {leading}
        <View style={{ flex: 1, gap: space.xxs }}>
          <Text variant="meta.footnote" tone="secondary">{label}</Text>
          <Text variant="body.primary">{value}</Text>
        </View>
      </View>
      {trailing}
    </View>
  );
}

/** The details sheet's content, in the register's order: title, hashtags, creator, tiles, description, about. */
export function VideoDetails(p: VideoDetailsProps) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const own = p.own;
  // Totals only from 5 (registers/video.v1.json analytics.totalsFrom), so nobody can be picked out; the server already holds back smaller ones.
  const count = (n: number | null | undefined) => (n && n >= video.analytics.totalsFrom ? w.number(n, { notation: 'compact', maximumFractionDigits: 1 }) : w.t('details.underFive'));
  const spoken = (t: string) => w.t('hashtags.spoken', { name: p.topic && hashtagOf(p.topic) === t ? topicName(p.topic) : t });
  const date = p.postedAt ? { day: w.date(p.postedAt, { day: 'numeric', month: 'short' }), year: w.date(p.postedAt, { year: 'numeric' }), short: w.date(p.postedAt, { day: 'numeric', month: 'short', year: 'numeric' }), full: w.date(p.postedAt, { dateStyle: 'long' }) } : null;
  const caps = (p.captions?.tracks ?? []).map((t) => languageLabel(t.lang, w.lang));
  // A partner's track: its name, who made it and the partner, so the music is always credited.
  const [track, setTrack] = useState<{ title: string; artists: string[]; source: 'epidemic' | 'pixabay' } | null>(null);
  useEffect(() => {
    setTrack(null);
    if (!p.videoId || !p.music || snap.connection === 'offline') return;
    let live = true;
    void session.api.get<{ track: { title: string; artists: string[]; source: 'epidemic' | 'pixabay' } | null }>(`/v1/videos/${encodeURIComponent(p.videoId)}/track`).then((r) => {
      if (live && r.ok) setTrack(r.data.track);
    });
    return () => {
      live = false;
    };
  }, [p.videoId, p.music, session, snap.connection]);
  const keeper = useKeepUpToggle();
  const keep = () => {
    if (!p.creator) return;
    keeper.toggle(p.creator.userId, p.creator.name, !p.keeping, p.onKeeping);
  };
  const e = p.engagement ?? null;
  // What everyone sees: the word, written out and styled by its strength, or "Just starting" before there is one.
  const said = (kind: WordKind, id: string | null) => (id ? w.t(`engagement.${kind}.${id}` as never) : w.t('engagement.notYet'));
  const spokenLine = (name: string, words: string, more?: string) => [w.t('engagement.spoken', { name, word: words }), more].filter(Boolean).join('. ');
  const mineral = e?.mineral ? w.t(`engagement.mineral.${e.mineral}` as never) : w.t('engagement.notYet');
  // The detail under each column's name: smaller, in the same size in every column.
  const big = (text: string, testID: string) => <Text variant="meta.footnote" align="center" style={{ fontWeight: '600' }} testID={testID}>{text}</Text>;
  // The YuhDate word in the caption: its colour and weight rise with its strength, as the other words do.
  const dateWord = (() => {
    if (!date) return null;
    const id = e?.date ?? null;
    const level = id ? wordStrength('YuhDate', id) : 1;
    const t = engagementTint(colors, 'horizon');
    const color = level >= 2 ? t.text : colors.text.secondary;
    const weight = level >= 5 ? '800' : level >= 3 ? '700' : level === 2 ? '600' : '500';
    const glow = level >= 5 ? { textShadowColor: withAlpha(t.bright, 0.55), textShadowRadius: 8 } : null;
    return <Text variant="meta.footnote" color={color} style={[{ fontWeight: weight }, glow]} testID="details-yuhdate-word">{said('YuhDate', id)}</Text>;
  })();
  const like = own
    ? { top: big(count(p.totals?.reactions), 'details-yuhlike-value'), label: spokenLine('YuhLike', count(p.totals?.reactions), w.t('video.totalsPrivate')) }
    : {
        top: <EngagementWord word={said('YuhLike', e?.like ?? null)} level={e?.like ? wordStrength('YuhLike', e.like) : 1} tint={engagementTint(colors, 'pulse')} testID="details-yuhlike-word" />,
        label: spokenLine('YuhLike', said('YuhLike', e?.like ?? null), p.reaction ? w.t('details.likeYours', { reaction: p.reaction }) : w.t('details.likeAsk')),
      };
  const views = own
    ? { top: big(count(p.totals?.views), 'details-yuhviews-value'), label: spokenLine('YuhViews', count(p.totals?.views), w.t('video.totalsPrivate')) }
    : {
        top: e?.mineral ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space.xs }} testID="details-yuhviews-level">
            <Mineral id={e.mineral} size={iconSize.xs} testID="details-yuhviews-level-mineral" />
            <Text variant="meta.footnote" align="center" style={{ fontWeight: '600' }}>{mineral}</Text>
          </View>
        ) : (
          <Text variant="meta.footnote" align="center" tone="secondary" testID="details-yuhviews-level">{mineral}</Text>
        ),
        label: spokenLine('YuhViews', mineral),
      };
  return (
    <View style={{ gap: space.lg }} testID="video-details">
      {p.hashtags.length ? (
        // Hashtags in their one place, one small coloured line just above the title like YouTube's (owner, 2026-12-22;
        // before, under it): no heading or chips, never mixed into the title's words, at most 5.
        <View accessibilityRole="list" accessibilityLabel={w.t('hashtags.label')} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm, rowGap: space.xxs, marginBottom: -space.md }} testID="details-hashtags">
          {p.hashtags.map((t) => (
            <Text key={t} variant="meta.footnote" color={colors.brand.text} accessibilityLabel={spoken(t)} style={{ fontWeight: '600' }} testID={`details-hashtag-${t}`}>{`#${t}`}</Text>
          ))}
        </View>
      ) : null}
      {/* The whole title, at YouTube's size (a card heading, one step under a section). */}
      {p.title ? <Text variant="heading.card" accessibilityRole="header" testID="details-title">{p.title}</Text> : null}

      {p.creator ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }} testID="details-creator">
          {p.creator.country ? <Flag code={p.creator.country} size={32} /> : null}
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 140, gap: space.xxs }}>
            <Text variant="body.primary" style={{ fontWeight: '700' }}>{p.creator.name}</Text>
            {p.creator.username ? <Text variant="meta.footnote" tone="secondary">{handleText(p.creator.username)}</Text> : null}
          </View>
          {!own ? (
            <Button
              size="sm"
              variant="primary"
              icon={p.keeping ? 'check' : 'add'}
              label={p.keeping ? w.t('video.rail.keeping') : w.t('video.rail.keepUp')}
              accessibilityLabel={p.keeping ? w.t('video.keepingUpName', { name: p.creator.name }) : w.t('video.keepUpWith', { name: p.creator.name })}
              selected={p.keeping}
              onPress={keep}
              testID="details-keep-up"
            />
          ) : null}
        </View>
      ) : null}
      <KeepUpUndo state={keeper} testID="details-keep-up-undo" />
      {p.searches && p.searches.length > 0 ? <SearchChips chips={p.searches} label={w.t('video.creatorSearches')} testID="details-searches" /> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }} testID="details-stats">
        <Stat top={<StatName icon="rail-react" color={colors.pulse.text} name="YuhLike" testID="details-yuhlike-caption" />} caption={like.top} label={like.label} onPress={own ? undefined : p.onReact} testID="details-yuhlike" />
        <Stat top={<StatName icon="yuh-views" color={colors.orbit.text} name="YuhViews" testID="details-yuhviews-caption" />} caption={views.top} label={views.label} testID="details-yuhviews" />
        <Stat
          top={<StatName icon="yuh-date" color={colors.horizon.text} name="YuhDate" testID="details-yuhdate-caption" />}
          caption={
            date ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'baseline' }} testID="details-yuhdate-sub">
                <Caption testID="details-yuhdate-value">{`${date.short} · `}</Caption>
                {dateWord}
              </View>
            ) : (
              <Caption testID="details-yuhdate-value">{w.t('details.notPosted')}</Caption>
            )
          }
          label={spokenLine('YuhDate', date?.full ?? w.t('details.notPosted'), date ? said('YuhDate', e?.date ?? null) : undefined)}
          testID="details-yuhdate"
        />
      </View>

      {p.description ? (
        <View style={{ gap: space.sm, padding: parts.card.padding, borderRadius: parts.card.radius, backgroundColor: colors.background.secondary }} testID="details-description">
          <Text variant="label.control" tone="secondary" accessibilityRole="header">{w.t('video.description')}</Text>
          <MentionText text={p.description} links={p.links ?? null} testID="details-description-text" />
        </View>
      ) : null}

      <View testID="details-about">
        <Text variant="label.control" tone="secondary" accessibilityRole="header">{w.t('details.about')}</Text>
        {/* Keep up with the YuhTopic, here and never over the video (owner, 2026-12-24): its new videos come in the round-up. */}
        {p.topic ? <Fact label="YuhTopic" value={topicName(p.topic)} trailing={<KeepUpThing target="topic" id={topicKey(p.topic)} name={topicName(p.topic)} named />} testID="details-topic" /> : null}
        {p.country ? <Fact label={w.t('details.country')} value={w.country(p.country)} leading={<Flag code={p.country} size={24} />} testID="details-country" /> : null}
        {p.language ? <Fact label={w.t('details.language')} value={languageLabel(p.language, w.lang)} testID="details-language" /> : null}
        {track ? <Fact label={w.t('music.inVideo')} value={`${isolate(trackLine(track, w.lang))} · ${isolate(w.t(`music.credit.${track.source}` as never))}`} leading={<Icon name="music" />} testID="details-music" /> : null}
        {caps.length ? <Fact label={w.t('captions.title')} value={caps.join(', ')} testID="details-captions" /> : null}
        <Fact label={w.t('details.format')} value={`${p.format} · ${w.t('video.length', { seconds: p.seconds })}`} testID="details-format" />
        {p.source ? <Fact label={w.t('details.source')} value={[p.source.label, ...p.source.countries.map((c) => w.country(c))].join(', ')} testID="details-source" /> : null}
      </View>

      {own && p.onEdit ? <Button size="sm" variant="secondary" icon="edit" label={w.t('details.edit')} onPress={p.onEdit} testID="details-edit" /> : null}
    </View>
  );
}
