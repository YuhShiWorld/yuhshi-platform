/**
 * The frame around every signed-in screen: top bar with Back (48 px, says where it goes), the tab bar
 * (bottom on phones, a side rail on wide screens), the honest sync status and the connection banner.
 */
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { PixelRatio, Platform as RNPlatform, Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderWidth, brand, cinema, gradients, iconSize, neutral, radius, space, toCssGradient, touchTarget, parts } from '@yuhshi/tokens';
import { navigation } from '@yuhshi/registers';
import { Banner, cardLift, GlassButton, Icon, IconButton, Text, useReducedMotion, useTheme, useSpacing, type IconName, Logo, KeyboardScroll, useKeyboardOpen } from '@yuhshi/ui';
import { useApp } from '../context';
import type { Tab } from '../nav';
import { endViewerSet, useViewerPlaying } from '../viewer-bus';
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
  crumbs?: Crumb[] | undefined;
}) {
  const unread = useUnread();
  const roomForBell = useWindowDimensions().width >= 420;
  const { w } = useApp();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const { compact } = useSpacing();
  const reduced = useReducedMotion();
  // Hidden only to the eye: screen readers still hear the screen's name. Eased with the mood timing, instant when reduced.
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
        /* Four controls do not fit on one row this narrow, so the search circle gives way (Search stays in Home and Watch). */
        <View style={{ width: '100%', paddingHorizontal: space.sm }}>
          <View style={{ minHeight: BACK_MIN, flexDirection: 'row', alignItems: 'center', columnGap: space.xs }}>
            {back ? <BackButton label={back.label} onPress={back.onPress} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: space.xs, marginStart: 'auto' }}>
              {onSearch && (back ? 1 : 0) + (onSync ? 1 : 0) + (onQuickHide ? 1 : 0) < 3 ? <IconButton icon="search" accessibilityLabel={w.t('search.label')} onPress={onSearch} testID="open-search" /> : null}
              {onSync ? <SyncPill onPress={onSync} /> : null}
              {onQuickHide ? <IconButton icon="hide" accessibilityLabel={w.t('quickHide.button')} onPress={onQuickHide} testID="quick-hide" /> : null}
            </View>
          </View>
          <View style={{ paddingBottom: space.sm }}>
            <Text variant="heading.card" testID="screen-title" style={titleLook}>
              {title}
            </Text>
          </View>
        </View>
      ) : (
        /* One row: back, title (wrapping in its own space), then status and Quick hide together at the end. */
        <View style={{ minHeight: BACK_MIN + space.sm, flexDirection: 'row', alignItems: 'center', columnGap: space.xs, paddingHorizontal: space.sm, width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center' }}>
          {back ? <BackButton label={back.label} onPress={back.onPress} /> : <View style={{ width: space.sm }} />}
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, paddingVertical: space.sm }}>
            {wide && crumbs && crumbs.length > 1 ? <Crumbs crumbs={crumbs} /> : null}
            <Text variant="heading.card" testID="screen-title" style={titleLook}>
              {title}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: space.xs, flexShrink: 0 }}>
            {/* Narrow phones keep room for the title: the bell gives way there, and the Profile dot and row stay. */}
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

/** The notifications bell: a small dot when something is new (read aloud as "new"), never a count. */
export function Bell({ unread, onPress, glass = false }: { unread: boolean; onPress: () => void; glass?: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const label = unread ? w.t('notifications.bellNew') : w.t('notifications.title');
  return (
    <View>
      {glass ? <GlassButton icon="notifications" size={touchTarget.min} accessibilityLabel={label} onPress={onPress} testID="open-notifications" /> : <IconButton icon="notifications" accessibilityLabel={label} onPress={onPress} testID="open-notifications" />}
      {unread ? <View pointerEvents="none" style={{ position: 'absolute', top: space.xs, end: space.xs, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand.bright, borderWidth: 2, borderColor: glass ? 'transparent' : colors.background.canvas }} testID="bell-dot" /> : null}
    </View>
  );
}

const TAB_ICONS: Record<Tab, IconName> = { discover: 'discover', world: 'world', keepups: 'friends', profile: 'profile' };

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
/**
 * A video playing on Discover's stage says so (owner, 2026-12-18: pass-through "is meant only for video play"): only
 * then does the bottom bar lie over the picture. The end of a set, loading, empty and error screens keep the plain bar.
 */
export const BarVideo = createContext<(on: boolean) => void>(() => {});

export function TabBar({ tabs, active, onChoose, onCreate, dots = {}, overVideo = false, onHeight }: { tabs: readonly Tab[]; active: Tab; onChoose: (t: Tab) => void; onCreate: () => void; dots?: Partial<Record<Tab, string>>; overVideo?: boolean; onHeight?: (h: number) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const wide = useWide();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { edge } = useSpacing();
  const playing = useViewerPlaying();
  // While someone types on a touch screen the bottom bar steps aside, so what is typed in sits on the keyboard like
  // the comments bar (owner, 2026-12-11; rule "keyboard"). The side rail on wide screens stays.
  const typing = useKeyboardOpen();
  const slots = tabs.length + 1;
  // Very large text or a narrow screen: icons only in the bar (names stay for screen readers and in the title).
  const compact = !wide && (width / slots < space.giant || PixelRatio.getFontScale() > 1.6);
  const item = (t: Tab) => {
    const ending = t === 'discover' && playing && active === 'discover';
    const on = t === active && !ending;
    const label = ending ? w.t('tabs.endSet') : w.t(`tabs.${t}`);
    const dot = ending ? undefined : dots[t];
    return (
      <Pressable
        key={t}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        aria-selected={on}
        accessibilityLabel={ending ? w.t('tabs.endSetLong') : dot ? `${label}. ${dot}` : label}
        onPress={() => (ending ? endViewerSet() : onChoose(t))}
        testID={ending ? 'tab-end-set' : `tab-${t}`}
        style={({ pressed }) => ({
          flex: wide ? undefined : 1,
          minHeight: touchTarget.comfortable + space.md,
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.xxs,
          paddingVertical: space.xs,
          paddingHorizontal: space.xxs,
          minWidth: 0,
          backgroundColor: pressed ? (overVideo ? cinema.glass : colors.background.secondary) : 'transparent',
        })}
      >
        <View style={{ paddingHorizontal: compact ? space.xs : space.md, paddingVertical: space.xxs, borderRadius: parts.chip.radius, backgroundColor: on ? (overVideo ? cinema.glassStrong : colors.background.secondary) : 'transparent' }}>
          <Icon name={ending ? 'end-set' : TAB_ICONS[t]} size={iconSize.md} selected={on} color={overVideo ? (on || ending ? cinema.ink : cinema.inkSoft) : on || ending ? colors.brand.text : colors.text.secondary} />
          {dot ? (
            <View
              aria-hidden
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              testID={`tab-dot-${t}`}
              style={{ position: 'absolute', top: space.xxs, end: compact ? space.xxs : space.sm, width: space.sm, height: space.sm, borderRadius: radius.full, backgroundColor: brand.pulse, borderWidth: borderWidth.hairline * 2, borderColor: overVideo ? cinema.background : colors.background.card }}
            />
          ) : null}
        </View>
        {compact ? null : (
          <Text variant="label.navigation" color={overVideo ? (on || ending ? cinema.ink : cinema.inkSoft) : on || ending ? colors.brand.text : colors.text.secondary} align="center" style={overVideo ? [parts.rail.textShadow, on ? { fontWeight: parts.mainAction.weight } : null] : undefined}>
            {label}
          </Text>
        )}
      </Pressable>
    );
  };
  const create = (
    <Pressable
      key="create"
      accessibilityRole="button"
      accessibilityLabel={w.t('tabs.createLong')}
      onPress={onCreate}
      testID="tab-create"
      style={{ flex: wide ? undefined : 1, minHeight: touchTarget.comfortable + space.md, alignItems: 'center', justifyContent: 'center', paddingVertical: space.xs, paddingHorizontal: space.xxs, minWidth: 0, width: wide ? parts.navBar.createWidth + space.lg : undefined, alignSelf: wide ? 'center' : undefined }}
    >
      <View
        style={[
          { width: '100%', maxWidth: parts.navBar.createWidth, height: parts.navBar.createHeight, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand.fill },
          RNPlatform.OS === 'web' ? ({ backgroundImage: toCssGradient(gradients.signature) } as object) : null,
        ]}
      >
        <Icon name="add" size={iconSize.md} color={RNPlatform.OS === 'web' ? neutral.white : colors.brand.onFill} />
      </View>
    </Pressable>
  );
  const order = [...tabs.slice(0, 2).map(item), create, ...tabs.slice(2).map(item)];
  if (typing && !wide) return null;
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={w.t('tabs.label')}
      testID="tab-bar"
      onLayout={onHeight ? (e) => onHeight(Math.round(e.nativeEvent.layout.height)) : undefined}
      {...({ dataSet: { over: overVideo ? 'video' : 'page' } } as object)}
      style={
        overVideo && !wide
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
          : wide
          ? { width: space.giant + space.huge, paddingTop: insets.top + space.lg, gap: space.xs, borderEndWidth: borderWidth.hairline, borderEndColor: colors.border.subtle, backgroundColor: colors.background.canvas }
          : {
              // Premium Fusion: a floating bar inset from the edges (the compact edge on small screens), solid so it
              // stays readable and fast on every phone.
              flexDirection: 'row',
              alignItems: 'center',
              marginHorizontal: Math.min(parts.navBar.inset, edge),
              marginBottom: insets.bottom + Math.min(parts.navBar.inset, edge),
              minHeight: parts.navBar.minHeight,
              borderRadius: parts.navBar.radius,
              borderWidth: borderWidth.hairline,
              borderColor: colors.border.subtle,
              backgroundColor: colors.background.card,
              overflow: 'hidden',
              shadowColor: cinema.background,
              shadowOpacity: 0.12,
              shadowRadius: space.xl,
              shadowOffset: { width: 0, height: space.sm },
              elevation: 6,
            }
      }
    >
      {wide ? (
        <View style={{ alignItems: 'center', paddingBottom: space.lg }}>
          <Logo surface="app-header" height={space.xxxl} emblemOnly />
        </View>
      ) : null}
      {order}
    </View>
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
      <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', gap: parts.page.sectionGap }}>{children}</View>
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
export function Section({ title, hint, children, flat = false }: { title?: string; hint?: string; children: ReactNode; flat?: boolean }) {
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
          <Text variant="heading.card" accessibilityRole="header">{title}</Text>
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
