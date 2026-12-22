/**
 * The one emoji and sticker picker (owner, 2026-12-17: "The emoji and stickers and all side should be that of Facebook,
 * when searching, keyboard collapses, how the different emoji categories are displayed and all you can see. This should
 * be applicable throughout the entire YuhShi ecosystem"). Used in every writing bar (YuhComments, YuhShi turns, Kin and
 * Spaces chat), in the keyboard's place on phones and tablets and as a pop-up above the bar on computers (`Composer`'s
 * panel). All sizes come from `parts.picker`.
 *
 * - Tabs across the top: Search, Recent, Emoji, then one per sticker group drawn with its first sticker on its tint.
 * - Mood chips that scroll sideways (Happy, In love, Sad …) jump to their group; on the Emoji tab the chips are the
 *   emoji sections (Smileys, Hands …) and the skin tone.
 * - A grid of 4 rounded tiles with the name under the art; the first sticker tile is ＋ Add yours.
 * - Search folds the tabs and chips away and brings the keyboard up; matches show above it (start of words, rule
 *   "search", in the person's language and English, mood words included). Back returns to the tabs.
 * - Tap a sticker to send it; hold it to see it big first (`peekMs`), let go to close.
 * - Recent stickers and emoji are kept on the device only.
 */
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Image, Modal, PixelRatio, Pressable, ScrollView, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { cinema, parts, space } from '@yuhshi/tokens';
import { video } from '@yuhshi/registers/video';
import { findMatches } from '@yuhshi/registers/find';
import { Icon, IconButton, KeyboardGroup, KeyboardRoom, KeyboardScroll, Skeleton, Text, TextField, threadHue, useKeyboardTop, useReducedMotion, useTheme, type IconName } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { loadEmojiWords } from '@yuhshi/i18n/emoji-words';
import { useApp } from '../context';
import { addRecent, loadEmoji } from './EmojiPicker';
import { buzz } from '../haptics';
import { drawsEmojiVersion } from '../emoji-support';
import { StickerArt } from './StickerArt';

type Emoji = typeof import('@yuhshi/registers/emoji');
type Tone = 0 | 1 | 2 | 3 | 4 | 5;
const P = parts.picker;
const GROUPS = video.comments.attachments.stickerGroups as Record<string, readonly string[]>;
export const STICKER_GROUP_IDS = Object.keys(GROUPS);
/** Mood chips and the sticker group each opens. */
export const MOODS = [
  ['happy', 'feelings'],
  ['inLove', 'love'],
  ['sad', 'support'],
  ['eating', 'food'],
  ['hello', 'greetings'],
  ['party', 'celebrations'],
  ['travel', 'travel'],
  ['nature', 'nature'],
] as const;
const TONE_HAND = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];

/** A sticker group's soft tint (its brand-family hue, faint). */
export function stickerTint(group: string): string {
  return `${threadHue(group)}2E`;
}
export function groupOfSticker(id: string): string {
  return STICKER_GROUP_IDS.find((g) => GROUPS[g]!.includes(id)) ?? STICKER_GROUP_IDS[0]!;
}
const stickerIcon = (id: string) => `sticker-${id}` as IconName;

/** The stickers matching a search, by their name in the person's language and English, their group and mood words. */
export function searchStickers(query: string, name: (id: string) => string, english: (id: string) => string, groupWords: (g: string) => string[]): string[] {
  const all = STICKER_GROUP_IDS.flatMap((g) => GROUPS[g]!.map((id) => ({ id, g })));
  return findMatches(all, query, { name: (s) => name(s.id), also: (s) => [english(s.id), ...groupWords(s.g)] }).map((s) => s.id);
}

/** A GIF from a free partner (KLIPY), as YuhShi's server hands it out. */
export type PartnerGif = { key: string; title: string; preview: { url: string; width: number; height: number }; full: { url: string; width: number; height: number } };
/** YuhShi's own GIF families (owner, 2026-12-17): the sticker groups that move, played in the GIF tab. */
export const GIF_FAMILIES = [
  ['yuhshi', 'yuhshi'],
  ['reactions', 'feelings'],
  ['answers', 'answers'],
  ['hello', 'greetings'],
  ['party', 'celebrations'],
  ['love', 'love'],
  ['support', 'support'],
  ['play', 'play'],
  ['travel', 'travel'],
] as const;

export interface PickerProps {
  onEmoji: (e: string) => void;
  /** A partner GIF was chosen (places that take GIFs). */
  onGif?: (g: PartnerGif) => void;
  /** Without it the picker shows emoji only (places that take no stickers). */
  onSticker?: (id: string) => void;
  /** ＋ Add yours: your own picture as a sticker, through YuhShi's photo checks. */
  onAddYours?: () => void;
  /**
   * ＋ opens everything in one place (owner, 2026-12-18: "the camera icon opens local gallery while the + opens up all
   * other things", Facebook's): the attachments sit in their own tab (a sound file; photos and videos come from the camera icon, owner 2026-12-18).
   */
  attach?: ReadonlyArray<{ id: string; label: string; icon: IconName; onPress: () => void; disabled?: boolean }>;
  testID: string;
}

export function Picker({ onEmoji, onSticker, onGif, onAddYours, attach, testID }: PickerProps) {
  const { w, prefs, setPrefs, session } = useApp();
  const { colors } = useTheme();
  const stickers = !!onSticker;
  const recentStickers = stickers ? (prefs.stickerRecent ?? []) : [];
  const recentEmoji = prefs.emojiRecent ?? [];
  const [tab, setTab] = useState<string>(() => (recentStickers.length || recentEmoji.length ? 'recent' : stickers ? STICKER_GROUP_IDS[0]! : attach?.length ? 'attach' : 'emoji'));
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [data, setData] = useState<Emoji | null>(null);
  const [section, setSection] = useState('smileys');
  const [groupsAhead, setGroupsAhead] = useState<number>(P.emojiGroupsAhead);
  const groupTops = useRef<Record<string, number>>({});
  const gridRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [jumping, setJumping] = useState<string | null>(null);
  const [local, setLocal] = useState<Readonly<Record<string, string>> | null>(null);
  const [measured, setWidth] = useState(0);
  // Until the grid is measured, the sheet's width (the screen less its edges) sizes the tiles, so nothing waits.
  const screenW = useWindowDimensions().width;
  const width = measured || Math.max(0, Math.min(screenW, parts.sheet.maxWidth) - space.lg * 2);
  const [peek, setPeek] = useState<string | null>(null);
  const tone = (prefs.emojiTone ?? 0) as Tone;
  const [family, setFamily] = useState<string>(GIF_FAMILIES[0][1]);
  // Partner GIFs (free, no ads): trending in the GIF tab, matches while searching; asked through YuhShi's server.
  const [partner, setPartner] = useState<{ gifs: PartnerGif[]; credit: string | null; available: boolean } | null>(null);
  const gifsOn = !!onGif;
  const keyboardUp = useKeyboardTop() !== null;
  useEffect(() => {
    let live = true;
    void loadEmoji().then((m) => live && setData(m));
    void loadEmojiWords(w.lang).then((x) => live && setLocal(x));
    return () => {
      live = false;
    };
  }, [w.lang]);

  const stickerName = (id: string) => w.t(`comments.stickerName.${id}` as WordKey);
  const groupName = (g: string) => w.t(`comments.stickerGroup.${g}` as WordKey);
  const moodWords = (g: string) => [groupName(g), ...MOODS.filter((m) => m[1] === g).map((m) => w.t(`picker.mood.${m[0]}` as WordKey))];
  const q = query.trim();
  useEffect(() => {
    if (!gifsOn || (tab !== 'gifs' && !searching)) return;
    const t = setTimeout(() => {
      void session.api.get<{ gifs: PartnerGif[]; credit: string | null; available: boolean }>(`/v1/gifs?locale=${encodeURIComponent(w.lang)}${q ? `&q=${encodeURIComponent(q)}` : ''}`).then((r) => {
        if (r.ok) setPartner(r.data);
      });
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [gifsOn, tab, searching, q, session, w.lang]);
  const foundStickers = useMemo(() => (stickers && q ? searchStickers(q, stickerName, stickerName, moodWords) : []), [q, stickers, w]);
  const foundEmoji = useMemo(() => (data && q ? data.drawable(data.searchEmoji(q, 80, local), drawsEmojiVersion).map((e) => data.inTone(e, tone)) : []), [data, q, local, tone]);

  const groupsShown = data ? data.emoji.groups.slice(0, Math.max(groupsAhead, 1)) : [];
  // A tap on a group's icon: draw up to that group, then scroll it to the top once its place is known.
  const jumpTo = (id: string) => {
    if (!data) return;
    const k = data.emoji.groups.findIndex((g) => g.id === id);
    setSection(id);
    setGroupsAhead((c) => Math.max(c, k + 1));
    setJumping(id);
  };
  useEffect(() => {
    if (!jumping) return;
    const t = setTimeout(() => {
      const y = groupTops.current[jumping];
      if (y !== undefined) gridRef.current?.scrollTo({ y, animated: false });
      setJumping(null);
    }, 0);
    return () => clearTimeout(t);
  }, [jumping, groupsAhead]);
  const sendSticker = (id: string) => {
    buzz(8);
    setPrefs({ stickerRecent: addRecent(prefs.stickerRecent, id, P.recentMax) });
    onSticker?.(id);
  };
  const sendEmoji = (e: string) => {
    onEmoji(e);
    setPrefs({ emojiRecent: addRecent(prefs.emojiRecent, e, data?.emoji.recentMax ?? P.recentMax) });
  };
  const openSearch = () => {
    setSearching(true);
    setQuery('');
  };

  const cols = P.columns;
  const tile = width ? Math.floor((width - P.gap * (cols - 1)) / cols) : 0;
  const stickerTile = (id: string) => (
    <StickerTile key={`s-${id}`} id={id} size={tile} name={stickerName(id)} onSend={() => sendSticker(id)} onPeek={(on) => setPeek(on ? id : null)} testID={`${testID}-${id}`} />
  );
  // WhatsApp's size (owner, 2026-12-22): the same emoji size everywhere (groups, Recent, search), 8 across on phones and
  // more across on wider panels; a little larger with large text.
  const emojiPt = Math.round(P.emoji * Math.min(P.emojiGrowMax, Math.max(1, PixelRatio.getFontScale())));
  const minCell = Math.max(P.emojiCell, Math.round(emojiPt * (P.emojiCell / P.emoji)));
  // As many cells as fit at least `emojiCell` wide: 8 across on a phone, more on wider panels, the cells sharing the width.
  const emojiCols = width ? Math.max(1, Math.floor(width / minCell)) : P.emojiPerRow;
  const cell = width ? Math.floor(width / emojiCols) : minCell;
  // Hold an emoji with skin tones to choose its tone (WhatsApp's); the choice becomes the person's one tone.
  const [toning, setToning] = useState<{ entry: [string, string, string[]?] } | null>(null);
  const emojiTile = (e: string, entry?: [string, string, string[]?]) => (
    <Pressable
      key={`e-${e}`}
      accessibilityRole="button"
      accessibilityLabel={w.t('comments.addEmoji', { emoji: e })}
      onPress={() => sendEmoji(e)}
      {...(entry?.[2] ? { onLongPress: () => { buzz(8); setToning({ entry }); }, delayLongPress: P.peekMs, accessibilityActions: [{ name: 'activate' }, { name: 'longpress', label: w.t('emoji.chooseTone') }], onAccessibilityAction: (ev: { nativeEvent: { actionName: string } }) => (ev.nativeEvent.actionName === 'longpress' ? setToning({ entry }) : sendEmoji(e)) } : {})}
      style={({ pressed }) => ({ width: cell, height: cell, alignItems: 'center', justifyContent: 'center', borderRadius: Math.round(cell / 4), backgroundColor: pressed ? colors.background.secondary : 'transparent' })}
      testID={`${testID}-e-${e}`}
    >
      <Text variant="body.primary" style={{ fontSize: emojiPt, lineHeight: Math.round(emojiPt * 1.25) }}>{e}</Text>
    </Pressable>
  );
  const emojiRow = (items: React.ReactNode[]) => <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{items}</View>;
  const gifCols = 2;
  const gifW = width ? Math.floor((width - P.gap * (gifCols - 1)) / gifCols) : 0;
  const gifTile = (g: PartnerGif) => (
    <Pressable key={g.key} accessibilityRole="button" accessibilityLabel={w.t('picker.sendSticker', { name: g.title || w.t('picker.gifs') })} onPress={() => onGif?.(g)} style={({ pressed }) => ({ width: gifW, height: Math.round(gifW * (g.preview.height && g.preview.width ? g.preview.height / g.preview.width : 0.75)), borderRadius: P.tileRadius / 2, overflow: 'hidden', backgroundColor: colors.background.secondary, transform: [{ scale: pressed ? parts.press.scale : 1 }] })} testID={`${testID}-gif-${g.key}`}>
      <Image source={{ uri: g.preview.url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
    </Pressable>
  );
  const partnerBlock = partner?.available && partner.gifs.length ? (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: P.gap }}>{partner.gifs.map(gifTile)}</View>
      {partner.credit ? <Text variant="meta.footnote" tone="secondary" style={{ textAlign: 'center' }} testID={`${testID}-gif-credit`}>{partner.credit}</Text> : null}
    </View>
  ) : null;
  const grid = (items: React.ReactNode[], header?: string) => (
    <>
      {header ? <Text variant="meta.footnote" tone="secondary" style={{ fontWeight: '700' }} accessibilityRole="header">{header}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: P.gap }}>{items}</View>
    </>
  );
  const chip = (id: string, label: string, on: boolean, onPress: () => void, tint?: string, icon?: IconName) => (
    <Pressable
      key={id}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{ height: P.chip, paddingHorizontal: P.chipPaddingInline, borderRadius: P.chip / 2, flexDirection: 'row', alignItems: 'center', gap: space.xs, backgroundColor: tint ?? 'transparent', borderWidth: tint ? (on ? 2 : 0) : 1.5, borderColor: tint ? colors.brand.text : colors.border.subtle }}
      testID={`${testID}-chip-${id}`}
    >
      {icon ? <Icon name={icon} size={P.chipIcon} color={colors.text.secondary} /> : null}
      <Text variant="body.secondary" style={{ fontWeight: '600', color: tint ? colors.text.primary : colors.text.secondary }}>{label}</Text>
    </Pressable>
  );

  const tabs: { id: string; label: string; draw: React.ReactNode }[] = [
    { id: 'search', label: w.t('picker.searchTab'), draw: <Icon name="search" size={P.tabIcon} color={colors.text.primary} /> },
    ...(attach?.length ? [{ id: 'attach', label: w.t('picker.attach'), draw: <Icon name="add" size={P.tabIcon} color={tab === 'attach' ? colors.brand.text : colors.text.primary} /> }] : []),
    { id: 'recent', label: w.t('picker.recent'), draw: <Icon name="timer" size={P.tabIcon} color={tab === 'recent' ? colors.brand.text : colors.text.primary} /> },
    { id: 'emoji', label: w.t('picker.emoji'), draw: <Icon name="emoji" size={P.tabIcon} color={tab === 'emoji' ? colors.brand.text : colors.text.primary} /> },
    ...(stickers || gifsOn ? [{ id: 'gifs', label: w.t('picker.gifs'), draw: <Text variant="label.control" style={{ fontWeight: '800', color: tab === 'gifs' ? colors.brand.text : colors.text.primary }}>GIF</Text> }] : []),
    ...(stickers
      ? STICKER_GROUP_IDS.map((g) => ({
          id: g,
          label: groupName(g),
          draw: (
            <View style={{ width: P.tabArt, height: P.tabArt, borderRadius: P.tabArtRadius, alignItems: 'center', justifyContent: 'center', backgroundColor: stickerTint(g) }}>
              <Icon name={stickerIcon(GROUPS[g]![0]!)} size={P.tabIcon} color={colors.brand.text} />
            </View>
          ),
        }))
      : []),
  ];

  let body: React.ReactNode;
  // Only the emoji grid and the search need the full emoji list; stickers, GIFs, Recent and Add show at once while it
  // loads (it was holding the first sticker group back on slow phones, owner rule 35: nothing waits that needn't).
  if (!data && (searching || tab === 'emoji')) body = <Skeleton shape="list" />;
  else if (searching) {
    const none = <Text variant="body.secondary" tone="secondary">{w.t('picker.none', { query: q })}</Text>;
    body = keyboardUp ? (
      // With the keyboard up: one row of matches that scrolls sideways, so the box, the search and the matches all fit.
      <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} {...({ dataSet: { part: 'scroll-row' } } as object)} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: P.gap, alignItems: 'center' }} testID={`${testID}-results`}>
        {q && foundStickers.length + foundEmoji.length === 0 ? none : null}
        {foundStickers.map((id) => <StickerTile key={id} id={id} size={P.chip * 1.4} name={stickerName(id)} bare onSend={() => sendSticker(id)} onPeek={(on) => setPeek(on ? id : null)} testID={`${testID}-${id}`} />)}
        {foundEmoji.map((e) => emojiTile(e))}
      </ScrollView>
    ) : (
      <View style={{ gap: space.sm }} testID={`${testID}-results`}>
        {q && foundStickers.length + foundEmoji.length === 0 ? none : null}
        {foundStickers.length ? grid(foundStickers.map(stickerTile)) : null}
        {foundEmoji.length ? emojiRow(foundEmoji.map((e) => emojiTile(e))) : null}
        {q ? partnerBlock : null}
      </View>
    );
  } else if (tab === 'attach' && attach?.length) {
    // Everything that is not a sticker, GIF or emoji: one tile each, the same size as the stickers.
    body = grid(attach.map((a) => (
      <Pressable
        key={a.id}
        accessibilityRole="button"
        accessibilityLabel={a.label}
        disabled={a.disabled}
        onPress={a.onPress}
        style={({ pressed }) => ({ width: tile, height: tile, borderRadius: P.tileRadius, alignItems: 'center', justifyContent: 'center', gap: space.xxs, padding: space.xxs, opacity: a.disabled ? 0.4 : 1, backgroundColor: colors.background.secondary, transform: [{ scale: pressed ? parts.press.scale : 1 }] })}
        testID={`${testID}-attach-${a.id}`}
      >
        <Icon name={a.icon} size={Math.round(tile * 0.3)} color={colors.brand.text} />
        <Text variant="meta.footnote" align="center" style={{ fontWeight: "600" }}>{a.label}</Text>
      </Pressable>
    )));
  } else if (tab === 'recent') {
    body =
      recentStickers.length || recentEmoji.length ? (
        <View style={{ gap: space.sm }}>
          {recentStickers.length ? grid(recentStickers.map(stickerTile)) : null}
          {recentEmoji.length ? emojiRow(recentEmoji.map((e) => emojiTile(e))) : null}
        </View>
      ) : (
        <Text variant="body.secondary" tone="secondary">{w.t('emoji.noRecent')}</Text>
      );
  } else if (tab === 'gifs') {
    // YuhShi's own GIFs first (the family chosen, moving), then the free partner's.
    body = (
      <View style={{ gap: space.md }}>
        {stickers ? grid((GROUPS[family] ?? []).map((id) => <StickerTile key={`g-${id}`} id={id} size={tile} name={stickerName(id)} moving onSend={() => sendSticker(id)} onPeek={(on) => setPeek(on ? id : null)} testID={`${testID}-gif-own-${id}`} />)) : null}
        {partnerBlock}
      </View>
    );
  } else if (tab === 'emoji' && data) {
    body = null; // One scrolling grid of every group, drawn below with its pinned headers.
  } else {
    const ids = GROUPS[tab] ?? [];
    body = grid([
      ...(onAddYours
        ? [
            <Pressable
              key="add"
              accessibilityRole="button"
              accessibilityLabel={w.t('picker.addYoursSpoken')}
              onPress={onAddYours}
              style={{ width: tile, height: tile, borderRadius: P.tileRadius, alignItems: 'center', justifyContent: 'center', gap: space.xxs, backgroundColor: colors.background.secondary }}
              testID={`${testID}-add-yours`}
            >
              <Icon name="add" size={Math.round(tile * 0.34)} color={colors.text.primary} />
              <Text variant="meta.footnote" style={{ fontWeight: '600' }} numberOfLines={1}>{w.t('picker.addYours')}</Text>
            </Pressable>,
          ]
        : []),
      ...ids.map(stickerTile),
    ]);
  }

  return (
    <View style={{ flex: 1, minHeight: 0, gap: space.xs }} accessibilityLabel={w.t('picker.title')} testID={testID}>
      {searching ? (
        <KeyboardGroup style={{ gap: space.xs, flex: keyboardUp ? undefined : 1, minHeight: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.xs }}>
            <IconButton icon="back" accessibilityLabel={w.t('picker.back')} onPress={() => setSearching(false)} testID={`${testID}-search-back`} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <TextField label={w.t('picker.search')} value={query} onChangeText={setQuery} autoFocus autoCorrect={false} autoCapitalize="none" returnKeyType="search" testID={`${testID}-search`} />
            </View>
          </View>
          {keyboardUp ? body : (
            <KeyboardScroll style={{ flex: 1, minHeight: 0 }} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
              {body}
            </KeyboardScroll>
          )}
        </KeyboardGroup>
      ) : (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} {...({ dataSet: { part: 'scroll-row' } } as object)} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.xxs }} accessibilityRole="tablist">
            {tabs.map((t) => (
              <Pressable
                key={t.id}
                accessibilityRole="tab"
                accessibilityLabel={t.label}
                accessibilityState={{ selected: tab === t.id }}
                onPress={() => (t.id === 'search' ? openSearch() : setTab(t.id))}
                style={{ width: P.tab, height: P.tabHeight, borderRadius: P.tabRadius, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === t.id ? `${colors.brand.text}33` : 'transparent' }}
                testID={`${testID}-tab-${t.id}`}
              >
                {t.draw}
              </Pressable>
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} {...({ dataSet: { part: 'scroll-row' } } as object)} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.xs }}>
            {chip('search', w.t('picker.searchTab'), false, openSearch, undefined, 'search')}
            {tab === 'gifs'
              ? GIF_FAMILIES.map(([f, g]) => chip(`gif-${f}`, w.t(`picker.gifFamily.${f}` as WordKey), family === g, () => setFamily(g), stickerTint(g)))
              : tab === 'emoji'
              ? [
                  // WhatsApp's row of group icons: a tap jumps to the group, the row marks the group being read.
                  ...data?.emoji.groups.map((g) => (
                    <Pressable
                      key={g.id}
                      accessibilityRole="button"
                      accessibilityLabel={w.t(`emoji.group.${g.id}` as WordKey)}
                      accessibilityState={{ selected: section === g.id }}
                      aria-selected={section === g.id}
                      onPress={() => jumpTo(g.id)}
                      style={{ minWidth: P.chip, height: P.chip, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: section === g.id ? colors.brand.text : 'transparent' }}
                      testID={`${testID}-chip-section-${g.id}`}
                    >
                      <Text variant="body.primary" style={{ fontSize: P.groupIcon, lineHeight: Math.round(P.groupIcon * 1.25), opacity: section === g.id ? 1 : 0.6 }}>{g.tab}</Text>
                    </Pressable>
                  )) ?? [],
                  chip('tone', `${TONE_HAND[tone]} ${w.t(`emoji.tone.${tone}` as WordKey)}`, false, () => setPrefs({ emojiTone: ((tone + 1) % 6) as Tone }), stickerTint('tone')),
                ]
              : stickers && tab !== 'attach'
                ? MOODS.map(([m, g]) => chip(`mood-${m}`, w.t(`picker.mood.${m}` as WordKey), tab === g, () => setTab(g), stickerTint(g)))
                : null}
          </ScrollView>
          {toning ? (
            // The tones of the emoji held: a tap sends that one and keeps it as the person's tone.
            <View accessibilityRole="toolbar" accessibilityLabel={w.t('emoji.chooseTone')} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xxs, padding: space.xxs, borderRadius: P.tileRadius, backgroundColor: colors.background.secondary }} testID={`${testID}-tones`}>
              {[toning.entry[0], ...(toning.entry[2] ?? [])].map((v, k) => (
                <Pressable key={v} accessibilityRole="button" accessibilityLabel={w.t(`emoji.tone.${k}` as WordKey)} onPress={() => { setPrefs({ emojiTone: k as Tone }); setToning(null); sendEmoji(v); }} style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }} testID={`${testID}-tone-${k}`}>
                  <Text variant="body.primary" style={{ fontSize: emojiPt, lineHeight: Math.round(emojiPt * 1.25) }}>{v}</Text>
                </Pressable>
              ))}
              <IconButton icon="close" accessibilityLabel={w.t('common.close')} onPress={() => setToning(null)} testID={`${testID}-tones-close`} />
            </View>
          ) : null}
          {tab === 'emoji' && data ? (
            // Every group in one grid, its name pinned at the top while it scrolls (WhatsApp's); drawn a few groups at a
            // time so the panel opens at once.
            <KeyboardScroll
              ref={gridRef}
              style={{ flex: 1, minHeight: 0 }}
              onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
              stickyHeaderIndices={groupsShown.map((_, k) => k * 2)}
              onScroll={(e) => {
                const n = e.nativeEvent;
                const y = n.contentOffset.y;
                const at = [...groupsShown].reverse().find((g) => (groupTops.current[g.id] ?? Infinity) <= y + 1);
                if (at && at.id !== section) setSection(at.id);
                if (y + n.layoutMeasurement.height > n.contentSize.height - cell * 4 && groupsShown.length < data.emoji.groups.length) setGroupsAhead((c) => c + 1);
              }}
              scrollEventThrottle={100}
              testID={`${testID}-grid`}
            >
              {groupsShown.flatMap((g) => [
                <View key={`h-${g.id}`} onLayout={(e) => { groupTops.current[g.id] = e.nativeEvent.layout.y; }} style={{ paddingVertical: space.xxs, backgroundColor: colors.background.card }} testID={`${testID}-group-${g.id}`}>
                  <Text variant="meta.footnote" tone="secondary" style={{ fontWeight: '700' }} accessibilityRole="header">{w.t(`emoji.group.${g.id}` as WordKey)}</Text>
                </View>,
                <View key={`g-${g.id}`} style={{ flexDirection: 'row', flexWrap: 'wrap', paddingBottom: space.sm }}>
                  {data.drawable(g.emoji, drawsEmojiVersion).map((e) => emojiTile(data.inTone(e, tone), e as [string, string, string[]?]))}
                </View>,
              ])}
            </KeyboardScroll>
          ) : (
            <KeyboardScroll style={{ flex: 1, minHeight: 0 }} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} testID={`${testID}-grid`}>
              <View style={{ gap: space.sm, paddingBottom: space.md }}>{body}</View>
            </KeyboardScroll>
          )}
        </>
      )}
      {peek ? <StickerPeek id={peek} name={stickerName(peek)} onClose={() => setPeek(null)} /> : null}
    </View>
  );
}

/** One sticker tile: tap sends it, holding shows it big (and says so to screen readers as an action). */
function StickerTile({ id, size, name, onSend, onPeek, bare, moving, testID }: { id: string; size: number; name: string; onSend: () => void; onPeek: (on: boolean) => void; bare?: boolean; moving?: boolean; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={w.t('picker.sendSticker', { name })}
      accessibilityActions={[{ name: 'activate' }, { name: 'longpress', label: w.t('picker.seeBig') }]}
      onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'longpress' ? onPeek(true) : onSend())}
      onPress={onSend}
      delayLongPress={P.peekMs}
      onLongPress={() => {
        buzz(8);
        onPeek(true);
      }}
      onPressOut={() => onPeek(false)}
      style={({ pressed }) => ({ width: size, height: size, borderRadius: P.tileRadius, alignItems: 'center', justifyContent: 'center', backgroundColor: bare ? 'transparent' : stickerTint(groupOfSticker(id)), transform: [{ scale: pressed ? parts.press.scale : 1 }] })}
      testID={testID}
    >
      <StickerArt id={id} size={Math.round(size * P.artShare)} color={colors.brand.text} still={!moving} />
      {!bare && size >= 64 ? (
        <Text variant="meta.footnote" numberOfLines={1} style={{ position: 'absolute', bottom: space.xs, start: space.xxs, end: space.xxs, textAlign: 'center', fontSize: P.nameSize, lineHeight: P.nameLine, fontWeight: '600', color: colors.text.secondary }}>
          {name}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** The sticker held: big, over a veil, until the finger lets go. */
function StickerPeek({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const { colors } = useTheme();
  useReducedMotion();
  return (
    <Modal transparent visible onRequestClose={onClose} animationType="none">
      <KeyboardRoom>
      <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={onClose} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: cinema.scrim }} testID="sticker-peek">
        <View style={{ width: P.peek, height: P.peek, maxWidth: '62%', aspectRatio: 1, borderRadius: P.peekRadius, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.card }}>
          <StickerArt id={id} size={Math.round(P.peek * 0.62)} color={colors.brand.text} />
        </View>
      </Pressable>
      </KeyboardRoom>
    </Modal>
  );
}
