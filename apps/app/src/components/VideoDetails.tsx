/**
 * A video's title over the video and its details (registers/video.v1.json details; owner, 2026-12-11: "Use same Title
 * minimalistic style ... which gets expanded when clicked, it expands showing the full details ... make something
 * unique to YuhShi"). Over the video: one calm line, the title (or the description's start), shortened at a whole
 * word with … and never cut mid-letter. A tap opens the details: the whole title, the Hashtags section (at most 5,
 * never mixed into the words), the creator, the four tiles YuhLike, YuhViews, YuhComment and YuhDate, the full
 * description and what the video is about. Everyone sees words and a mineral in the tiles (the Hybrid Public
 * Engagement System, owner 2026-12-11); the numbers are the creator's alone, each from 5 and never who.
 * Two by two on phones, one row from 600 px.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { wordStrength, type Levels, type WordKind } from '@yuhshi/registers/engagement';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import { hashtagOf, topicName } from '@yuhshi/registers/topics';
import { video, type Captions } from '@yuhshi/registers/video';
import { iconSize, parts, radius, space, touchTarget } from '@yuhshi/tokens';
import { Button, EngagementWord, Flag, handleText, Icon, Mineral, Text, engagementTint, useTheme, type EngagementRole, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { languageLabel } from '../lists';
import { MentionText } from './Mentions';

type Variant = 'body.primary' | 'body.secondary';

/** The words that fit on one line: whole words only, with … when some are left (never a cut letter). */
export function shortLine(words: readonly string[], n: number): string {
  return n >= words.length ? words.join(' ') : `${words.slice(0, Math.max(1, n)).join(' ')} …`;
}

/**
 * One line over the video (the title, or the description's start): measured with hidden copies, so the shown words
 * always fit one line at any width and text size. One very long word may take a second line rather than be cut.
 */
export function TitleLine({ text, color, variant = 'body.secondary', style, onPress, testID = 'video-title' }: { text: string; color: string; variant?: Variant; style?: object; onPress: () => void; testID?: string }) {
  const { w } = useApp();
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const [width, setWidth] = useState(0);
  const [line, setLine] = useState(0);
  // Binary search over how many words fit, trying them all first: `lo` fits (or is the one word that must show),
  // `hi` is the fewest known not to fit.
  const fresh = () => ({ lo: 1, hi: words.length + 1, done: words.length <= 1 });
  const [search, setSearch] = useState(fresh);
  useEffect(() => setSearch(fresh()), [words, width, line]); // eslint-disable-line react-hooks/exhaustive-deps
  const trying = search.done ? null : search.hi === words.length + 1 ? words.length : Math.floor((search.lo + search.hi) / 2);
  const measured = (e: LayoutChangeEvent) => {
    if (search.done || !line || trying === null) return;
    const fits = e.nativeEvent.layout.height <= line * 1.5;
    setSearch((s) => {
      const lo = fits ? Math.max(s.lo, trying) : s.lo;
      const hi = fits ? s.hi : Math.min(s.hi, trying);
      return { lo, hi, done: lo === words.length || hi - lo <= 1 };
    });
  };
  const shown = search.done ? shortLine(words, search.lo) : text;
  const hide = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityHint={w.t('details.open')}
      onPress={onPress}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      style={({ pressed }) => ({ alignSelf: 'stretch', minHeight: touchTarget.min - space.md, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
      testID={testID}
    >
      <Text variant={variant} color={color} style={[style, { opacity: !search.done && line ? 0 : 1 }]} testID={`${testID}-text`}>{shown}</Text>
      {/* Hidden copies: one line's height, and the words being tried; never read or seen. */}
      <View pointerEvents="none" style={{ position: 'absolute', start: 0, end: 0, top: 0, opacity: 0 }} {...hide}>
        <Text variant={variant} style={style} onLayout={(e) => setLine(e.nativeEvent.layout.height)}>{'Ag'}</Text>
      </View>
      {trying !== null && width ? (
        <View pointerEvents="none" style={{ position: 'absolute', start: 0, end: 0, top: 0, opacity: 0 }} {...hide}>
          <Text key={trying} variant={variant} style={style} onLayout={measured}>{shortLine(words, trying)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export type DetailsCreator = { userId: string; name: string; username: string | null; country: string | null };

export type VideoDetailsProps = {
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
  /** Comments are off: no YuhComment tile. */
  commentsOff?: boolean;
  onEdit?: () => void;
};

/** From 600 px the four tiles sit in one row; on phones, two by two. */
const ONE_ROW = 600;

/**
 * One of the four tiles: a tinted round symbol, the creator's number (their own video only), what everyone sees (a
 * word or a mineral) and the name under it. Each grows to share its row and wraps under the others at large text, so
 * no word is ever cut.
 */
function Tile({ icon, tint, name, value, level, sub, label, basis, onPress, testID }: { icon: IconName; tint: { fill: string; text: string }; name: string; value?: string; level?: ReactNode; sub?: string; label: string; basis: `${number}%`; onPress?: () => void; testID: string }) {
  const { colors } = useTheme();
  const body = (
    <>
      <View style={{ width: parts.group.shortcut, height: parts.group.shortcut, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.main, borderWidth: 2, borderColor: tint.fill }}>
        <Icon name={icon} size={iconSize.md} color={tint.text} />
      </View>
      {value ? <Text variant="data.value" align="center" testID={`${testID}-value`}>{value}</Text> : null}
      {sub ? <Text variant="meta.footnote" tone="secondary" align="center" testID={`${testID}-sub`}>{sub}</Text> : null}
      {level}
      <Text variant="meta.footnote" align="center" style={{ fontWeight: '700', color: tint.text }}>{name}</Text>
    </>
  );
  const box = { flexGrow: 1, flexBasis: basis, minWidth: 120, alignItems: 'center' as const, gap: space.xs, paddingVertical: space.md, paddingHorizontal: space.sm, borderRadius: parts.card.radius, backgroundColor: colors.background.secondary };
  // One spoken line per tile ("YuhViews: Gold"); the parts inside are not read again.
  const quiet = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [box, { transform: [{ scale: pressed ? parts.press.scale : 1 }] }]} testID={testID}>
      <View {...quiet} style={{ alignItems: 'center', gap: space.xs }}>{body}</View>
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={label} style={box} testID={testID}>{body}</View>
  );
}

/** A YuhViews mineral with its name written beside it. */
function MineralChip({ id, testID }: { id: string; testID: string }) {
  const { w } = useApp();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space.xs }} testID={testID}>
      <Mineral id={id} size={iconSize.md} testID={`${testID}-mineral`} />
      <Text variant="meta.footnote" align="center" style={{ fontWeight: '700' }}>{w.t(`engagement.mineral.${id}` as never)}</Text>
    </View>
  );
}

/** A labelled line in About this video: the label over its value, the value never cut. */
function Fact({ label, value, leading, testID }: { label: string; value: string; leading?: ReactNode; testID: string }) {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border.subtle }} testID={testID}>
      {leading}
      <View style={{ flex: 1, gap: space.xxs }}>
        <Text variant="meta.footnote" tone="secondary">{label}</Text>
        <Text variant="body.primary">{value}</Text>
      </View>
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
  const date = p.postedAt ? { day: w.date(p.postedAt, { day: 'numeric', month: 'short' }), year: w.date(p.postedAt, { year: 'numeric' }), full: w.date(p.postedAt, { dateStyle: 'long' }) } : null;
  const caps = (p.captions?.tracks ?? []).map((t) => languageLabel(t.lang, w.lang));
  const keep = () => {
    if (!p.creator) return;
    const on = !p.keeping;
    p.onKeeping(on);
    void session.queue(on ? 'keep_up.started' : 'keep_up.stopped', snap.me?.userId ?? '', { creator: p.creator.userId }, 'essential');
  };
  const [rowWidth, setRowWidth] = useState(0);
  const basis = rowWidth >= ONE_ROW ? '22%' : '45%';
  const e = p.engagement ?? null;
  // What everyone sees: the word, written out and styled by its strength, or "Just starting" before there is one.
  const said = (kind: WordKind, id: string | null) => (id ? w.t(`engagement.${kind}.${id}` as never) : w.t('engagement.notYet'));
  const word = (kind: WordKind, role: EngagementRole, id: string | null, testID: string) => (
    <EngagementWord word={said(kind, id)} level={id ? wordStrength(kind, id) : 1} tint={engagementTint(colors, role)} testID={testID} />
  );
  const tileSpoken = (name: string, words: string, more?: string) => [w.t('engagement.spoken', { name, word: words }), more].filter(Boolean).join('. ');
  const mineral = e?.mineral ? w.t(`engagement.mineral.${e.mineral}` as never) : w.t('engagement.notYet');
  const people = p.totals?.commentPeople;
  const like = own
    ? { value: count(p.totals?.reactions), label: tileSpoken('YuhLike', said('YuhLike', e?.like ?? null), count(p.totals?.reactions)) }
    : { sub: p.reaction ?? w.t('details.likeNone'), label: tileSpoken('YuhLike', said('YuhLike', e?.like ?? null), p.reaction ? w.t('details.likeYours', { reaction: p.reaction }) : w.t('details.likeAsk')) };
  return (
    <View style={{ gap: space.lg }} testID="video-details">
      {p.title ? <Text variant="heading.section" accessibilityRole="header" testID="details-title">{p.title}</Text> : null}

      {p.hashtags.length ? (
        <View style={{ gap: space.sm }} testID="details-hashtags">
          <Text variant="label.control" tone="secondary" accessibilityRole="header">{w.t('hashtags.label')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {p.hashtags.map((t) => (
              <View key={t} accessible accessibilityLabel={spoken(t)} style={{ paddingHorizontal: parts.chip.paddingInline, minHeight: touchTarget.min - space.md, justifyContent: 'center', borderRadius: parts.chip.radius, backgroundColor: colors.background.secondary, maxWidth: '100%' }} testID={`details-hashtag-${t}`}>
                <Text variant="label.control" color={colors.brand.text}>{`#${t}`}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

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
              variant="secondary"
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

      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} onLayout={(ev) => setRowWidth(Math.round(ev.nativeEvent.layout.width))} testID="details-tiles">
          <Tile icon="rail-react" tint={colors.pulse} name="YuhLike" basis={basis} {...(like.value ? { value: like.value } : {})} level={word('YuhLike', 'pulse', e?.like ?? null, 'details-yuhlike-word')} {...(like.sub ? { sub: like.sub } : {})} label={like.label} onPress={own ? undefined : p.onReact} testID="details-yuhlike" />
          <Tile icon="show" tint={colors.orbit} name="YuhViews" basis={basis} {...(own ? { value: count(p.totals?.views) } : {})} level={e?.mineral ? <MineralChip id={e.mineral} testID="details-yuhviews-level" /> : <EngagementWord word={mineral} level={1} tint={engagementTint(colors, 'orbit')} testID="details-yuhviews-level" />} label={tileSpoken('YuhViews', mineral, own ? count(p.totals?.views) : undefined)} testID="details-yuhviews" />
          {p.commentsOff ? null : (
            <Tile
              icon="rail-comments"
              tint={colors.connection}
              name="YuhComment"
              basis={basis}
              {...(own ? { value: count(p.totals?.comments) } : {})}
              level={word('YuhComment', 'human', e?.comment ?? null, 'details-yuhcomment-word')}
              {...(own && people ? { sub: w.tn('details.commentPeople', people) } : {})}
              label={tileSpoken('YuhComment', said('YuhComment', e?.comment ?? null), own ? [count(p.totals?.comments), people ? w.tn('details.commentPeople', people) : null].filter(Boolean).join(' ') : undefined)}
              testID="details-yuhcomment"
            />
          )}
          <Tile icon="events" tint={colors.horizon} name="YuhDate" basis={basis} value={date?.day ?? w.t('details.notPosted')} level={date ? word('YuhDate', 'horizon', e?.date ?? null, 'details-yuhdate-word') : null} {...(date ? { sub: date.year } : {})} label={tileSpoken('YuhDate', date?.full ?? w.t('details.notPosted'), date ? said('YuhDate', e?.date ?? null) : undefined)} testID="details-yuhdate" />
        </View>
        <Text variant="meta.footnote" tone="secondary" testID="details-counts-note">{own ? w.t('video.totalsPrivate') : w.t('details.countsPrivate')}</Text>
      </View>

      {p.description ? (
        <View style={{ gap: space.sm, padding: parts.card.padding, borderRadius: parts.card.radius, backgroundColor: colors.background.secondary }} testID="details-description">
          <Text variant="label.control" tone="secondary" accessibilityRole="header">{w.t('video.description')}</Text>
          <MentionText text={p.description} links={p.links ?? null} testID="details-description-text" />
        </View>
      ) : null}

      <View testID="details-about">
        <Text variant="label.control" tone="secondary" accessibilityRole="header">{w.t('details.about')}</Text>
        {p.topic ? <Fact label="YuhTopic" value={topicName(p.topic)} testID="details-topic" /> : null}
        {p.country ? <Fact label={w.t('details.country')} value={w.country(p.country)} leading={<Flag code={p.country} size={24} />} testID="details-country" /> : null}
        {p.language ? <Fact label={w.t('details.language')} value={languageLabel(p.language, w.lang)} testID="details-language" /> : null}
        {caps.length ? <Fact label={w.t('captions.title')} value={caps.join(', ')} testID="details-captions" /> : null}
        <Fact label={w.t('details.format')} value={`${p.format} · ${w.t('video.length', { seconds: p.seconds })}`} testID="details-format" />
        {p.source ? <Fact label={w.t('details.source')} value={[p.source.label, ...p.source.countries.map((c) => w.country(c))].join(', ')} testID="details-source" /> : null}
      </View>

      {own && p.onEdit ? <Button variant="secondary" icon="edit" label={w.t('details.edit')} onPress={p.onEdit} testID="details-edit" /> : null}
    </View>
  );
}
