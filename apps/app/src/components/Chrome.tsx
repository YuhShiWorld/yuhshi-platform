/**
 * The frame around every signed-in screen: top bar with Back (48 px, says where it goes), the tab bar
 * (bottom on phones, a side rail on wide screens), the honest sync status and the connection banner.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, PixelRatio, Platform as RNPlatform, Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderWidth, brand, cinema, gradients, iconSize, neutral, radius, space, toCssGradient, touchTarget, parts } from '@yuhshi/tokens';
import { navigation } from '@yuhshi/registers';
import { Banner, cardLift, CreateMark, move, useOnVideoShadow, GlassButton, RailButton, Icon, IconButton, Text, useReducedMotion, useTheme, useSpacing, type IconName, Logo, KeyboardScroll, NewSpark, useKeyboardOpen } from '@yuhshi/ui';
import { ClosedHere } from '../closed-here';
import { useApp } from '../context';
import type { Tab } from '../nav';
import { useDayOn } from '../day';
import { useUnread } from '../dots';

/** Wide screens get a side rail and centred content (Navigation Framework: list and detail on big screens). */
export const WIDE = 768;
export const CONTENT_MAX = 720;
const BACK_MIN = navigation.targets.backControlMinPt;

export function useWide() {
  return useWindowDimensions().width >= WIDE;
}

export function BackButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID="back"
      style={({ pressed }) => ({
        minWidth: BACK_MIN,
        minHeight: BACK_MIN,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.full,
        backgroundColor: pressed ? colors.background.secondary : 'transparent',
      })}
    >
      <Icon name="back" size={iconSize.md} color={colors.text.primary} />
    </Pressable>
  );
}

export function SyncPill({ onPress }: { onPress: () => void }) {
  const { w, snap } = useApp();
  const { colors } = useTheme();
  const compact = useWindowDimensions().width < parts.compact.statusWordsFrom;
  const { waiting, attention } = snap.outbox;
  const offline = snap.connection === 'offline';
  let icon: IconName = 'synced';
  let label = w.t('sync.allSent');
  let color = colors.state.success.text;
  if (attention) {
    icon = 'failed';
    label = w.tn('sync.attention', attention);
    color = colors.state.warning.text;
  } else if (waiting) {
    icon = offline ? 'saved-locally' : 'on-its-way';
    label = w.tn('sync.waiting', waiting);
    color = colors.text.secondary;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}. ${w.t('storage.waiting')}`}
      accessibilityLiveRegion="polite"
      onPress={onPress}
      testID="sync-pill"
      style={({ pressed }) => ({
        minHeight: touchTarget.min,
        minWidth: touchTarget.min,
        justifyContent: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: parts.chip.gap,
        paddingHorizontal: compact ? 0 : parts.chip.paddingInline,
        borderRadius: parts.chip.radius,
        flexShrink: 1,
        backgroundColor: pressed ? colors.background.secondary : 'transparent',
      })}
    >
      <Icon name={icon} size={iconSize.sm} color={color} />
      {compact ? null : (
        <Text variant="meta.timestamp" color={color} style={{ flexShrink: 1 }}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function ConnectionBanner() {
  const { w, snap } = useApp();
  if (snap.connection === 'offline') return <Banner tone="info" icon="offline" message={w.t('connection.offline')} testID="banner-offline" />;
  if (snap.connection === 'weak') return <Banner tone="info" icon="weak-connection" message={w.t('connection.weak')} testID="banner-weak" />;
  return null;
}

export interface Crumb {
  label: string;
  onPress?: () => void;
}

/** Where you are, on wide screens: each step back up is one tap (Navigation Framework: breadcrumbs). */
function Crumbs({ crumbs }: { crumbs: Crumb[] }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View accessibilityRole="navigation" accessibilityLabel={w.t('breadcrumbs.label')} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }} testID="crumbs">
      {crumbs.map((c, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          {i > 0 ? <Icon name="forward" size={iconSize.sm - space.xs} color={colors.text.muted} /> : null}
          {c.onPress ? (
            <Pressable accessibilityRole="link" onPress={c.onPress} style={{ minHeight: touchTarget.min, justifyContent: 'center' }}>
              <Text variant="meta.footnote" color={colors.brand.text}>{c.label}</Text>
            </Pressable>
          ) : (
            <Text variant="meta.footnote" tone="secondary" aria-current="page">{c.label}</Text>
          )}
        </View>
      ))}
    </View>
  );
}

export function TopBar({
  title,
  back,
  onSync,
  onQuickHide,
  onSearch,
  onNotifications,
  onAbout,
  crumbs,
  titleHidden = false,
}: {
  title: string;
  /** A screen with a large greeting hides the bar's title until the greeting scrolls away (decision 11, 2026-12-08). */
  titleHidden?: boolean;
  back?: { label: string; onPress: () => void } | undefined;
  onSync?: (() => void) | undefined;
  onQuickHide?: (() => void) | undefined;
  /** The search circle (owner, 2026-12-03): top right of every main screen. */
  onSearch?: (() => void) | undefined;
  /** The bell (owner, 2026-12-09): a dot when something is new, never a number. */
  onNotifications?: (() => void) | undefined;
  /** What's this? on wide screens; on phones it is the first row of Search (rule "screen-help"). */
  onAbout?: (() => void) | undefined;
  crumbs?: Crumb[] | undefined;
}) {
  const unread = useUnread();
  const { width } = useWindowDimensions();
  const roomForBell = width >= 420;
  // On the smallest phones the round buttons, which have their own space inside, stand side by side, so the longest Yuh
  // names keep one line in every browser (YuhOpportunity broke by one letter in Firefox, CI, 2026-12-26).
  const gap = width < 390 ? 0 : space.xs;
  // The largest text on a 360 phone leaves 180 points: four buttons of 44 fit when they stand side by side.
  const tight = width < 4 * BACK_MIN + 2 * space.sm + 3 * space.xs;
  const { w } = useApp();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const { compact } = useSpacing();
  const reduced = useReducedMotion();
  // Hidden only to the eye: screen readers still hear the screen's name. Eased with the mood timing, instant when reduced.
  // A word as long as German's "Benachrichtigungen" keeps one line beside the buttons in the next smaller letters.
  const longWord = width < 480 && title.split(/[\s-]+/).some((p) => [...p].length > 15);
  const titleLook = [
    { opacity: titleHidden ? 0 : 1 },
    !reduced && RNPlatform.OS === 'web' ? ({ transitionProperty: 'opacity', transitionDuration: `${parts.mood.duration}ms` } as object) : null,
  ];
  return (
    <View
      style={{
        paddingTop: insets.top,
        backgroundColor: colors.background.canvas,
        borderBottomWidth: borderWidth.hairline,
        borderBottomColor: colors.border.subtle,
      }}
    >
      {compact ? (
        /* Compact layout (below 360 CSS px: small phones, browser zoom, very large text): the controls keep one row
           and the title gets the full width under them, lined up with the page edge. Nothing ever drops under the title. */
        /* Four controls fit on one row this narrow, not five: beside Back, the search circle gives way (Search stays in Home and Watch). */
        <View style={{ width: '100%', paddingHorizontal: space.sm }}>
          <View style={{ minHeight: BACK_MIN, flexDirection: 'row', alignItems: 'center', columnGap: tight ? 0 : space.xs, marginHorizontal: tight ? -(width - 4 * BACK_MIN > 0 ? space.sm - (width - 4 * BACK_MIN) / 2 : space.sm) : 0 }}>
            {back ? <BackButton label={back.label} onPress={back.onPress} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: tight ? 0 : space.xs, marginStart: 'auto' }}>
              {/* What's this? and Listen to this screen are otherwise reached through Search, which gives way here: large text needs them most. */}
              {onAbout ? <IconButton icon="idea" accessibilityLabel={w.t('help.what')} onPress={onAbout} testID="open-about" /> : null}
              {onSearch && (back ? 1 : 0) + (onSync ? 1 : 0) + (onQuickHide ? 1 : 0) + (onAbout ? 1 : 0) < 4 ? <IconButton icon="search" accessibilityLabel={w.t('search.label')} onPress={onSearch} testID="open-search" /> : null}
              {onSync ? <SyncPill onPress={onSync} /> : null}
              {onQuickHide ? <IconButton icon="hide" accessibilityLabel={w.t('quickHide.button')} onPress={onQuickHide} testID="quick-hide" /> : null}
            </View>
          </View>
          <View style={{ paddingBottom: space.sm }}>
            <Text variant={longWord ? 'label.button' : 'heading.card'} testID="screen-title" accessibilityRole="header" style={titleLook}>
              {title}
            </Text>
          </View>
        </View>
      ) : (
        /* One row: back, title (wrapping in its own space), then status and Quick hide together at the end. */
        <View style={{ minHeight: BACK_MIN + space.sm, flexDirection: 'row', alignItems: 'center', columnGap: gap, paddingHorizontal: space.sm, width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center' }}>
          {back ? <BackButton label={back.label} onPress={back.onPress} /> : <View style={{ width: space.sm }} />}
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, paddingVertical: space.sm }}>
            {wide && crumbs && crumbs.length > 1 ? <Crumbs crumbs={crumbs} /> : null}
            <Text variant={longWord ? 'label.button' : 'heading.card'} testID="screen-title" accessibilityRole="header" style={titleLook}>
              {title}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: gap, flexShrink: 0 }}>
            {/* Narrow phones keep room for the title: the bell gives way there, and the Profile dot and row stay. */}
            {onAbout && wide ? <IconButton icon="idea" accessibilityLabel={w.t('help.what')} onPress={onAbout} testID="open-about" /> : null}
            {onNotifications && roomForBell ? <Bell unread={unread > 0} onPress={onNotifications} /> : null}
            {onSearch ? <IconButton icon="search" accessibilityLabel={w.t('search.label')} onPress={onSearch} testID="open-search" /> : null}
            {onSync ? <SyncPill onPress={onSync} /> : null}
            {onQuickHide ? <IconButton icon="hide" accessibilityLabel={w.t('quickHide.button')} onPress={onQuickHide} testID="quick-hide" /> : null}
          </View>
        </View>
      )}
    </View>
  );
}

/** The notifications bell: YuhShi's spark when something is new (read aloud as "new"), never a count (rule "signs"). */
export function Bell({ unread, onPress, glass = false, onVideo = false }: { unread: boolean; onPress: () => void; glass?: boolean; onVideo?: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const label = unread ? w.t('notifications.bellNew') : w.t('notifications.title');
  return (
    <View>
      {onVideo ? <RailButton icon="notifications" size={iconSize.md} accessibilityLabel={label} onPress={onPress} testID="open-notifications" /> : glass ? <GlassButton icon="notifications" size={touchTarget.min} accessibilityLabel={label} onPress={onPress} testID="open-notifications" /> : <IconButton icon="notifications" accessibilityLabel={label} onPress={onPress} testID="open-notifications" />}
      {unread ? <View pointerEvents="none" style={{ position: 'absolute', top: space.xxs, end: space.xxs }} testID="bell-dot"><NewSpark size={parts.signs.bell} {...(onVideo || glass ? { color: cinema.ink } : {})} /></View> : null}
    </View>
  );
}

const TAB_ICONS: Record<Tab, IconName> = { discover: 'home', world: 'world', keepups: 'friends', profile: 'profile' };

/**
 * YuhHome's floating tiles (HOME, owner 2026-12-19): how much room they take at the foot of the page (so the last row
 * is never under them), and the page telling them to slide away while it scrolls down.
 */
export const HomeBar = createContext<{ room: number; setAway: (away: boolean) => void }>({ room: 0, setAway: () => {} });

/**
 * The bottom bar (owner, 2026-12-08, YuhShi 2.0): Discover · World · ＋ · Keep Ups · Profile. While a set plays,
 * Discover becomes End Set in the same place, so one spot always means in or out of videos. The ＋ opens the Start a
 * menu. On wide screens the same five sit in the side rail. A dot (never a number) says something waits in a tab; its
 * reason is read aloud with the tab's name.
 */
/**
 * How tall the bottom bar is where it lies over a video (Discover): what sits at a video's foot (the name, the title,
 * the rail, the line) stays clear of it while the picture runs under it.
 */
export const BarOverVideo = createContext(0);
export const useBarOverVideo = () => useContext(BarOverVideo);
/** A screen under the Discover tab that is a page, not a video (a wide video's page), asks for the plain bar. */
export const BarPlain = createContext<(plain: boolean) => void>(() => {});
/** The bar's short names keep their own letter spacing with More space in text, so each stays one whole word on small phones. */
const wholeNames = { letterSpacing: 0 };
/** A tab's name of more than nine letters in one word stays on its line in slightly closer letters. */
const closeNames = { letterSpacing: -0.4 };

/**
 * A video playing on Discover's stage says so (owner, 2026-12-18: pass-through "is meant only for video play"): only
 * then does the bottom bar lie over the picture. The end of a set, loading, empty and error screens keep the plain bar.
 */
export const BarVideo = createContext<(on: boolean) => void>(() => {});

export function TabBar({ tabs, active, onChoose, onCreate, dots = {}, overVideo = false, floating = false, away = false, onHeight, onAll }: { /** All of YuhShi, the last item of the side rail (owner, 2026-12-23). */ onAll?: () => void; tabs: readonly Tab[]; active: Tab; onChoose: (t: Tab) => void; onCreate: () => void; dots?: Partial<Record<Tab, string>>; overVideo?: boolean; floating?: boolean; away?: boolean; onHeight?: (h: number) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const wide = useWide();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const dayOn = useDayOn();
  const { edge } = useSpacing();
  // While someone types on a touch screen the bottom bar steps aside, so what is typed in sits on the keyboard like
  // the comments bar (owner, 2026-12-11; rule "keyboard"). The side rail on wide screens stays.
  const typing = useKeyboardOpen();
  const videoShadow = useOnVideoShadow();
  const slots = tabs.length + 1;
  // Very large text or a narrow screen: icons only in the bar (names stay for screen readers and in the title).
  const compact = !wide && (width / slots < space.giant || width < parts.places.smallBelow || PixelRatio.getFontScale() > 1.6);
  // Pinterest's tiles on phones and tablets (HOME, owner 2026-12-19): each tab its own rounded tile, icon over word,
  // with the page showing between them; over a video the bar stays see-through (rule 37), on wide screens a side rail.
  const tiles = !wide && !overVideo;
  const inset = Math.min(parts.navBar.inset, edge);
  // The tiles share the width: never wider than the token, and narrower on the smallest screens and at 200% text so the
  // bar never scrolls sideways (each tile stays the whole of its share, its touch area included).
  const tileSize = Math.min(parts.navBar.tile, Math.floor((width - inset * 2 - parts.navBar.tileGap * (slots - 1)) / slots));
  const reduced = useReducedMotion();
  const slide = useRef(new Animated.Value(0)).current;
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!floating) return;
    const to = away ? height + space.lg : 0;
    if (reduced) slide.setValue(to);
    else Animated.timing(slide, { toValue: to, ...move(away ? 'out' : 'in'), useNativeDriver: RNPlatform.OS !== 'web' }).start();
  }, [away, floating, height, reduced, slide]);
  const item = (t: Tab) => {
    // Discover stays Discover while a set plays (owner, 2026-12-18): End set sits at the end of the progress line.
    const on = t === active;
    const label = w.t(`tabs.${t}`);
    const dot = dots[t];
    return (
      <Pressable
        key={t}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        aria-selected={on}
        accessibilityLabel={dot ? `${label}. ${dot}` : label}
        onPress={() => onChoose(t)}
        testID={`tab-${t}`}
        style={({ pressed }) =>
          tiles
            ? {
                width: tileSize,
                minHeight: tileSize,
                alignItems: 'center',
                justifyContent: 'center',
                gap: space.xxs,
                paddingVertical: space.xs,
                // The whole tile for its word: some languages' names are long.
                paddingHorizontal: 0,
                borderRadius: parts.navBar.tileRadius,
                borderWidth: borderWidth.hairline,
                borderColor: colors.border.subtle,
                backgroundColor: pressed ? colors.background.secondary : colors.background.card,
                transform: [{ scale: pressed && !reduced ? 0.94 : 1 }],
                shadowColor: cinema.background,
                shadowOpacity: 0.16,
                shadowRadius: space.lg,
                shadowOffset: { width: 0, height: space.xs },
                elevation: 4,
              }
            : {
                flex: wide ? undefined : 1,
                minHeight: touchTarget.comfortable + space.md,
                alignItems: 'center',
                justifyContent: 'center',
                gap: space.xxs,
                paddingVertical: space.xs,
                paddingHorizontal: space.xxs,
                minWidth: 0,
                backgroundColor: pressed ? (overVideo ? cinema.glass : colors.background.secondary) : 'transparent',
              }
        }
      >
        <View style={[{ paddingHorizontal: tiles ? 0 : compact ? space.xs : space.md, paddingVertical: space.xxs, borderRadius: parts.chip.radius, backgroundColor: on && !overVideo && !tiles ? colors.background.secondary : 'transparent' }, overVideo ? videoShadow.icon : null]}>
          {/* Over a video the chosen tab is plain bold white, with no glass behind it (NEW UPDATE, owner 2026-12-18). */}
          <Icon name={TAB_ICONS[t]} size={iconSize.md} selected={on} bold={overVideo} color={overVideo ? (on ? cinema.ink : cinema.inkSoft) : on ? colors.brand.text : colors.text.secondary} />
          {dot ? (
            <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" testID={`tab-dot-${t}`} style={{ position: 'absolute', top: -space.xs, end: compact ? -space.xxs : tiles ? -space.sm : space.xxs }}>
              <NewSpark size={parts.signs.tab} {...(overVideo ? { color: cinema.ink } : {})} />
            </View>
          ) : null}
        </View>
        {compact ? null : (
          <Text variant={tiles ? 'meta.timestamp' : 'label.navigation'} color={overVideo ? (on ? cinema.ink : cinema.inkSoft) : on ? colors.brand.text : colors.text.secondary} align="center" numberOfLines={tiles ? 2 : undefined} style={overVideo ? [videoShadow.text, on ? { fontWeight: '800' } : { fontWeight: '600' }, wholeNames] : tiles ? [{ fontWeight: on ? '800' : '600' }, label.split(/\s/).some((p) => [...p].length > 9) ? closeNames : wholeNames] : undefined}>
            {label}
          </Text>
        )}
      </Pressable>
    );
  };
  // In a very small tile (200% text) the ＋ fills it and stays square, never squashed to a sliver.
  // Over a video there are no tiles: it keeps to its own share of the bar, never over YuhWorld or Keep ups.
  const createWidth = wide ? parts.navBar.createWidth : !tiles ? Math.min(parts.navBar.createWidth, Math.floor((width - inset * 2) / slots) - space.xxs) : tileSize - space.md >= parts.navBar.createHeight ? Math.min(parts.navBar.createWidth, tileSize - space.md) : tileSize - space.xs;
  const create = (
    <Pressable
      key="create"
      accessibilityRole="button"
      accessibilityLabel={w.t('tabs.createLong')}
      onPress={onCreate}
      testID="tab-create"
      style={({ pressed }) =>
        tiles
          ? { width: tileSize, minHeight: tileSize, alignItems: 'center', justifyContent: 'center', borderRadius: parts.navBar.tileRadius, borderWidth: borderWidth.hairline, borderColor: colors.border.subtle, backgroundColor: colors.background.card, transform: [{ scale: pressed && !reduced ? 0.94 : 1 }], shadowColor: cinema.background, shadowOpacity: 0.16, shadowRadius: space.lg, shadowOffset: { width: 0, height: space.xs }, elevation: 4 }
          : { flex: wide ? undefined : 1, minHeight: touchTarget.comfortable + space.md, alignItems: 'center', justifyContent: 'center', paddingVertical: space.xs, paddingHorizontal: space.xxs, minWidth: 0, width: wide ? parts.navBar.createWidth + space.lg : undefined, alignSelf: wide ? 'center' : undefined }
      }
    >
      {({ pressed }) => <CreateMark pressed={pressed} width={createWidth} height={Math.min(parts.navBar.createHeight, createWidth)} />}
    </Pressable>
  );
  const order = [...tabs.slice(0, 2).map(item), create, ...tabs.slice(2).map(item)];
  if (typing && !wide) return null;
  return (
    <Animated.View
      accessibilityRole="tablist"
      accessibilityLabel={w.t('tabs.label')}
      testID="tab-bar"
      onLayout={(e) => {
        const h = Math.round(e.nativeEvent.layout.height);
        setHeight(h);
        onHeight?.(h);
      }}
      {...({ dataSet: { over: overVideo ? 'video' : tiles ? 'tiles' : 'page', away: floating && away ? 'yes' : 'no' } } as object)}
      style={
        tiles
          ? {
              // The tiles sit in a clear strip: the page shows between them. On YuhHome the strip floats over the page
              // and slides away while it scrolls down (HOME).
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: compact ? 'stretch' : 'flex-end',
              gap: parts.navBar.tileGap,
              paddingHorizontal: inset,
              paddingTop: space.xs,
              paddingBottom: insets.bottom + inset,
              backgroundColor: 'transparent',
              ...(floating ? { position: 'absolute' as const, start: 0, end: 0, bottom: 0, zIndex: 3, transform: [{ translateY: slide }] } : {}),
            }
          : overVideo && !wide
          ? {
              // Over a video (Discover) the bar passes through like the ＋ camera's mode row (owner, 2026-12-18:
              // "Bottom bar should be pass through like this with the icon color adjusted to match accordingly"): no
              // card, the video's own bottom scrim behind white words and icons; ＋ keeps its fill (rule 30).
              position: 'absolute',
              start: 0,
              end: 0,
              bottom: 0,
              zIndex: 2,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: Math.min(parts.navBar.inset, edge),
              paddingBottom: insets.bottom + Math.min(parts.navBar.inset, edge),
              minHeight: parts.navBar.minHeight,
              backgroundColor: 'transparent',
            }
          : { width: space.giant + space.huge, paddingTop: insets.top + space.lg, gap: space.xs, borderEndWidth: borderWidth.hairline, borderEndColor: colors.border.subtle, backgroundColor: colors.background.canvas }
      }
    >
      {wide ? (
        <View style={{ alignItems: 'center', paddingBottom: space.lg }}>
          <Logo surface="app-header" height={space.xxxl} emblemOnly ring={dayOn} />
        </View>
      ) : null}
      {order}
      {wide && onAll ? (
        <Pressable accessibilityRole="button" accessibilityLabel={w.t('places.title')} onPress={onAll} testID="rail-all" style={({ pressed }) => ({ minHeight: touchTarget.comfortable + space.md, alignItems: 'center', justifyContent: 'center', gap: space.xxs, paddingHorizontal: space.xxs, backgroundColor: pressed ? colors.background.secondary : 'transparent' })}>
          <Icon name="discover" size={iconSize.md} color={colors.text.secondary} />
          <Text variant="meta.footnote" align="center" tone="secondary">{w.t('places.title')}</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

/** Scrolling page body, centred and never wider than reading width. */
/**
 * The tab frame tells its top bar whether to hide the title (decision 11, owner 2026-12-08): a screen that opens with a
 * large greeting shows it in the page, and the bar's own title appears only once the greeting has scrolled away.
 */
export const LargeTitleContext = createContext<(hidden: boolean) => void>(() => {});

/** For a page whose first block is a large greeting: hides the bar's title while that block is on screen. */
export function useLargeTitle() {
  const setHidden = useContext(LargeTitleContext);
  const bottom = useRef(0);
  const last = useRef<boolean | null>(null);
  const report = (hidden: boolean) => {
    if (last.current === hidden) return;
    last.current = hidden;
    setHidden(hidden);
  };
  useEffect(() => {
    report(true);
    return () => setHidden(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setHidden]);
  return {
    /** onLayout of the greeting block. */
    measure: (e: { nativeEvent: { layout: { y: number; height: number } } }) => {
      bottom.current = e.nativeEvent.layout.y + e.nativeEvent.layout.height;
    },
    /** Page's onScrollY. */
    onScrollY: (y: number) => report(y < bottom.current),
  };
}

export function Page({ children, testID, footer, onScrollY }: { children: ReactNode; testID?: string; footer?: ReactNode; onScrollY?: (y: number) => void }) {
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const scroll = (
    <KeyboardScroll
      testID={testID}
      {...(onScrollY ? { onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => onScrollY(e.nativeEvent.contentOffset.y), scrollEventThrottle: 32 } : {})}
      style={{ flex: 1, backgroundColor: colors.background.canvas }}
      contentContainerStyle={{ flexGrow: 1, paddingVertical: edge }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', gap: parts.page.sectionGap }}>
        {testID ? <ClosedHere testID={testID} /> : null}
        {children}
      </View>
    </KeyboardScroll>
  );
  if (!footer) return scroll;
  // A page's main action stays in view under the scrolling part (owner 2026-12-03: Post is never scrolled away).
  return (
    <View style={{ flex: 1, backgroundColor: colors.background.canvas }}>
      {scroll}
      <View style={{ borderTopWidth: borderWidth.hairline, borderTopColor: colors.border.subtle, paddingHorizontal: edge, paddingVertical: space.md }} testID={testID ? `${testID}-footer` : undefined}>
        <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', gap: space.sm }}>{footer}</View>
      </View>
    </View>
  );
}

/**
 * A titled group of rows: the title on the page, the rows in one card (Hybrid Premium Layout V1, owner 2026-12-08).
 * The card hides its last row's divider so its own edge is the only line.
 */
/** `action`: one small button beside the title, such as the eye over a list of the person's own money. */
export function Section({ title, hint, action, children, flat = false }: { title?: string; hint?: string; action?: ReactNode; children: ReactNode; flat?: boolean }) {
  const { colors } = useTheme();
  const { edge, compact } = useSpacing();
  // `flat`: the children are cards already (a list of YuhShis), so they sit straight on the canvas, never a card
  // inside a card.
  if (flat) {
    return (
      <View style={{ gap: space.sm }}>
        {title ? (
          <View style={{ paddingHorizontal: edge, gap: space.xxs }}>
            <Text variant="heading.card" accessibilityRole="header">{title}</Text>
            {hint ? <Text variant="body.secondary" tone="secondary">{hint}</Text> : null}
          </View>
        ) : null}
        <View>{children}</View>
      </View>
    );
  }
  return (
    <View style={{ gap: space.sm }}>
      {title ? (
        <View style={{ paddingHorizontal: edge, gap: space.xxs }}>
          {action ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Text variant="heading.card" accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>{title}</Text>
              {action}
            </View>
          ) : (
            <Text variant="heading.card" accessibilityRole="header">{title}</Text>
          )}
          {hint ? <Text variant="body.secondary" tone="secondary">{hint}</Text> : null}
        </View>
      ) : null}
      <View
        style={{
          // Very little room (the compact rule): the card spans the width, so long words such as country names
          // keep one line instead of breaking.
          marginHorizontal: compact ? 0 : edge,
          backgroundColor: colors.background.card,
          borderRadius: parts.card.radius,
          borderWidth: parts.card.border,
          borderColor: colors.border.subtle,
          overflow: 'hidden',
          ...cardLift(colors.elevation.card),
        }}
        {...({ dataSet: { part: 'card' } } as object)}
      >
        <View style={{ marginBottom: -borderWidth.hairline }}>{children}</View>
      </View>
    </View>
  );
}

export function Padded({ children }: { children: ReactNode }) {
  const { edge } = useSpacing();
  return <View style={{ paddingHorizontal: edge, gap: parts.page.stackGap }}>{children}</View>;
}
