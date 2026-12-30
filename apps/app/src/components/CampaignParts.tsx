/** YuhCampaign's own parts (approved boards, 2026-12-08): tabs with a line, a brief as a card, what is to post, a video to look at, one line of the story. */
import { useEffect, useMemo, useState } from 'react';
import { PixelRatio, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { WordKey } from '@yuhshi/i18n';
import { borderWidth, parts, radius, space, touchTarget } from '@yuhshi/tokens';
import { Button, Card, Icon, Row, Text, useSpacing, useTheme } from '@yuhshi/ui';
import { dayWords, usd } from '../ads';
import { categoryWords, placesWords, placeState, postWords, type BriefCard, type CampaignNote, type MyPlace } from '../campaign';
import { useApp } from '../context';
import { Mark } from '../screens/Business';
import { isolate } from '../text-breaks';
import { PictureImage } from './Still';

const P = parts.campaign;

/** The page's tabs: one line that scrolls sideways where it is longer than the screen, a line under the chosen one. */
export function LineTabs<T extends string>({ label, tabs, value, onChange, testID }: { label: string; tabs: ReadonlyArray<{ value: T; label: string }>; value: T; onChange: (v: T) => void; testID: string }) {
  const { colors } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" accessibilityLabel={label} {...({ dataSet: { part: 'scroll-row' } } as object)} contentContainerStyle={{ flexGrow: 1, borderBottomWidth: borderWidth.hairline, borderBottomColor: colors.border.subtle }} testID={testID}>
      {tabs.map((t) => {
        const on = t.value === value;
        return (
          <Pressable key={t.value} accessibilityRole="tab" accessibilityState={{ selected: on }} aria-selected={on} onPress={() => onChange(t.value)} testID={`${testID}-${t.value}`} style={{ minHeight: touchTarget.min, justifyContent: 'center', paddingHorizontal: space.md, borderBottomWidth: P.tabLine, borderBottomColor: on ? colors.brand.fill : 'transparent' }}>
            <Text variant="label.control" color={on ? colors.brand.text : colors.text.secondary}>{t.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Who asks: the business's mark and name on their own quiet block, as on the approved card. */
export function BrandBlock({ brand, orgId, logo }: { brand: string; orgId: string | null; logo: string | null }) {
  const { colors } = useTheme();
  return (
    <View style={{ minHeight: P.brand, borderRadius: parts.ads.squareRadius, backgroundColor: colors.background.secondary, alignItems: 'center', justifyContent: 'center', gap: space.xs, padding: space.sm }}>
      <Mark name={brand} size={P.mark} {...(logo && orgId ? { logo: `/v1/orgs/${orgId}/logo?w=128&v=${logo}` } : {})} />
      <Text variant="meta.footnote" align="center" tone="secondary" style={{ fontWeight: '700' }}>{isolate(brand)}</Text>
    </View>
  );
}

export function BriefCardView({ card, width, onOpen }: { card: BriefCard; width?: number | undefined; onOpen: () => void }) {
  const { w } = useApp();
  return (
    <View style={width ? { width } : { alignSelf: 'stretch' }} testID={`brief-${card.id}`}>
      <Card style={{ flexGrow: 1 }}>
        <View style={{ gap: space.md, flexGrow: 1 }}>
          <BrandBlock brand={card.brand} orgId={card.orgId} logo={card.logo} />
          <View style={{ gap: space.xs, flexGrow: 1 }}>
            <Text variant="heading.card" accessibilityRole="header" {...({ dir: 'auto', lang: card.lang } as object)}>{isolate(card.title)}</Text>
            <Text variant="body.secondary" tone="secondary" {...({ dir: 'auto', lang: card.lang } as object)}>{isolate(card.line)}</Text>
            <Text variant="body.secondary">{`${postWords(w, card.post)} · ${categoryWords(w, card.category)}`}</Text>
            <Text variant="body.secondary" tone="secondary" testID="brief-facts">{[w.t('work.youGet', { price: usd(w, card.youGetCents) }), placesWords(w, card.countries, 'camp.everyCountry'), w.t('camp.by', { day: dayWords(w, card.applyBy) })].join(' · ')}</Text>
          </View>
          <Button fullWidth size="sm" variant={card.place ? 'secondary' : 'primary'} label={w.t(card.place ? 'camp.see' : 'camp.apply')} accessibilityLabel={`${w.t(card.place ? 'camp.see' : 'camp.apply')}: ${card.title}`} onPress={onOpen} testID={`brief-open-${card.id}`} />
        </View>
      </Card>
    </View>
  );
}

/** What is to post, by when and how far it is: a table where there is room, rows elsewhere. */
export function Deliverables({ items, onOpen }: { items: MyPlace[]; onOpen: (p: MyPlace) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { rowInline } = useSpacing();
  const { width } = useWindowDimensions();
  const day = (p: MyPlace) => (p.dueAt ? w.date(p.dueAt, { day: 'numeric', month: 'short' }) : '');
  if (width < P.tableFrom || PixelRatio.getFontScale() > 1.4)
    return <>{items.map((p) => <Row key={p.id} title={isolate(p.title)} detail={`${postWords(w, p.post)} · ${w.t('camp.due', { day: day(p) })}\n${placeState(w, p, 'creator')}`} onPress={() => onOpen(p)} testID={`deliver-${p.id}`} />)}</>;
  const line = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.md, paddingHorizontal: rowInline, paddingVertical: space.sm, minHeight: touchTarget.min };
  const cols = [2, 1.2, 0.8, 1.4];
  return (
    <View testID="deliver-table">
      <View aria-hidden style={line}>{(['campaign', 'post', 'due', 'status'] as const).map((k, i) => <Text key={k} variant="label.control" tone="secondary" style={{ flex: cols[i], minWidth: 0 }}>{w.t(`camp.col.${k}`)}</Text>)}</View>
      {items.map((p) => {
        const cells = [isolate(p.title), postWords(w, p.post), day(p), placeState(w, p, 'creator')];
        return (
          <Pressable key={p.id} accessibilityRole="link" accessibilityLabel={cells.join('. ')} onPress={() => onOpen(p)} style={({ pressed }) => ({ ...line, borderTopWidth: borderWidth.hairline, borderColor: colors.border.subtle, backgroundColor: pressed ? colors.background.secondary : 'transparent' })} testID={`deliver-${p.id}`}>
            {cells.map((c, i) => <Text key={i} variant={i ? 'body.secondary' : 'body.primary'} style={{ flex: cols[i], minWidth: 0 }}>{c}</Text>)}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A video to look at where it stands: its still, then it plays with sound. `at` is its address on YuhShi's server. */
export function LookAt({ at, title, aspect, testID }: { at: string; title: string; aspect: number; testID: string }) {
  const { w } = useApp();
  const [on, setOn] = useState(false);
  const wide = aspect >= 1;
  return (
    <View style={{ width: '100%', maxWidth: wide ? P.stillWide : P.still, aspectRatio: Math.max(0.5, Math.min(aspect || 0.5625, 2)), borderRadius: parts.ads.squareRadius, overflow: 'hidden', backgroundColor: parts.ads.mark, alignItems: 'center', justifyContent: 'center' }} testID={testID}>
      {on ? <Playing at={at} label={title} /> : (
        <>
          <PictureImage path={`${at}/still`} />
          <Pressable accessibilityRole="button" accessibilityLabel={w.t('camp.play', { title })} onPress={() => setOn(true)} style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, alignItems: 'center', justifyContent: 'center' }} testID={`${testID}-play`}>
            <View style={{ width: touchTarget.min, height: touchTarget.min, borderRadius: radius.full, backgroundColor: parts.ads.mark, borderWidth: borderWidth.hairline, borderColor: parts.ads.markLine, alignItems: 'center', justifyContent: 'center' }}><Icon name="play" color={parts.ads.markText} /></View>
          </Pressable>
        </>
      )}
    </View>
  );
}
function Playing({ at, label }: { at: string; label: string }) {
  const { platform, prefs } = useApp();
  const [token, setToken] = useState<string | null | undefined>(platform.kind === 'native' ? undefined : null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  const source = useMemo(() => (token === undefined ? null : { uri: `${platform.apiBase}${at}/file`, useCaching: Platform.OS !== 'web', ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }), [platform, at, token]);
  const player = useVideoPlayer(source, (p) => {
    // It starts on a tap, so with sound, unless the person starts videos muted (rule "autoplay-sound").
    p.muted = prefs.videoMuted === true;
    p.play();
  });
  return <VideoView playsInline player={player} nativeControls contentFit="contain" accessibilityLabel={label} style={{ width: '100%', height: '100%' }} />;
}

/** One message, or one thing that happened, in the campaign's own line of time. */
export function StoryLine({ note, other }: { note: CampaignNote; other: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const who = note.by === null ? null : note.mine ? w.t('work.you') : other;
  const when = w.ago(note.at);
  if (note.event)
    return (
      <Text variant="meta.footnote" tone="secondary" align="center" testID={`camp-event-${note.event}`}>
        {[who, w.t(`camp.event.${note.event}` as WordKey), note.words ? isolate(note.words) : null, when.short].filter(Boolean).join(' · ')}
      </Text>
    );
  return (
    <View accessible accessibilityLabel={`${who}. ${note.words}. ${when.spoken}`} style={{ alignItems: note.mine ? 'flex-end' : 'flex-start', gap: space.xxs }} testID={`camp-message-${note.id}`}>
      <View style={{ maxWidth: `${P.say * 100}%` as `${number}%`, borderRadius: parts.chat.bubbleRadius, paddingHorizontal: parts.chat.bubbleInline, paddingVertical: parts.chat.bubbleBlock, backgroundColor: note.mine ? colors.selected.fill : colors.background.card, ...(note.mine ? {} : { borderWidth: borderWidth.hairline, borderColor: colors.border.subtle }) }}>
        <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(note.words)}</Text>
      </View>
      <Text variant="meta.footnote" tone="secondary">{`${who} · ${when.short}`}</Text>
    </View>
  );
}
