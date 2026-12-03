/**
 * The frame around every signed-in screen: top bar with Back (48 px, says where it goes), the tab bar
 * (bottom on phones, a side rail on wide screens), the honest sync status and the connection banner.
 */
import type { ReactNode } from 'react';
import { PixelRatio, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderWidth, cinema, iconSize, radius, space, touchTarget, parts } from '@yuhshi/tokens';
import { navigation } from '@yuhshi/registers';
import { Banner, Icon, IconButton, Text, useTheme, useSpacing, type IconName, Logo } from '@yuhshi/ui';
import { useApp } from '../context';
import type { Tab } from '../nav';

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
  crumbs,
}: {
  title: string;
  back?: { label: string; onPress: () => void } | undefined;
  onSync?: (() => void) | undefined;
  onQuickHide?: (() => void) | undefined;
  crumbs?: Crumb[] | undefined;
}) {
  const { w } = useApp();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const { compact } = useSpacing();
  return (
    <View
      style={{
        paddingTop: insets.top,
        backgroundColor: colors.background.main,
        borderBottomWidth: borderWidth.hairline,
        borderBottomColor: colors.border.subtle,
      }}
    >
      {compact ? (
        /* Compact layout (below 360 CSS px: small phones, browser zoom, very large text): the controls keep one row
           and the title gets the full width under them, lined up with the page edge. Nothing ever drops under the title. */
        <View style={{ width: '100%', paddingHorizontal: space.sm }}>
          <View style={{ minHeight: BACK_MIN, flexDirection: 'row', alignItems: 'center', columnGap: space.xs }}>
            {back ? <BackButton label={back.label} onPress={back.onPress} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: space.xs, marginStart: 'auto' }}>
              {onSync ? <SyncPill onPress={onSync} /> : null}
              {onQuickHide ? <IconButton icon="hide" accessibilityLabel={w.t('quickHide.button')} onPress={onQuickHide} testID="quick-hide" /> : null}
            </View>
          </View>
          <View style={{ paddingBottom: space.sm }}>
            <Text variant="heading.card" testID="screen-title">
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
            <Text variant="heading.card" testID="screen-title">
              {title}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: space.xs, flexShrink: 0 }}>
            {onSync ? <SyncPill onPress={onSync} /> : null}
            {onQuickHide ? <IconButton icon="hide" accessibilityLabel={w.t('quickHide.button')} onPress={onQuickHide} testID="quick-hide" /> : null}
          </View>
        </View>
      )}
    </View>
  );
}

const TAB_ICONS: Record<Tab, IconName> = { world: 'world', discover: 'discover', yuhshi: 'yuhshi', phrasebook: 'phrasebook', profile: 'profile' };

export function TabBar({ tabs, active, onChoose }: { tabs: readonly Tab[]; active: Tab; onChoose: (t: Tab) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const wide = useWide();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { edge } = useSpacing();
  // Very large text or a narrow screen: icons only in the bar (names stay for screen readers and in the title).
  const compact = !wide && (width / tabs.length < space.giant || PixelRatio.getFontScale() > 1.6);
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={w.t('tabs.label')}
      testID="tab-bar"
      style={
        wide
          ? { width: space.giant + space.huge, paddingTop: insets.top + space.lg, gap: space.xs, borderEndWidth: borderWidth.hairline, borderEndColor: colors.border.subtle, backgroundColor: colors.background.main }
          : {
              // Premium Fusion: a floating bar inset from the edges (the compact edge on small screens), solid so it
              // stays readable and fast on every phone.
              flexDirection: 'row',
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
      {tabs.map((t) => {
        const on = t === active;
        const label = w.t(`tabs.${t}`);
        return (
          <Pressable
            key={t}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            accessibilityLabel={label}
            onPress={() => onChoose(t)}
            testID={`tab-${t}`}
            style={({ pressed }) => ({
              flex: wide ? undefined : 1,
              minHeight: touchTarget.comfortable + space.md,
              alignItems: 'center',
              justifyContent: 'center',
              gap: space.xxs,
              paddingVertical: space.xs,
              paddingHorizontal: space.xxs,
              minWidth: 0,
              backgroundColor: pressed ? colors.background.secondary : 'transparent',
            })}
          >
            <View style={{ paddingHorizontal: compact ? space.xs : space.md, paddingVertical: space.xxs, borderRadius: parts.chip.radius, backgroundColor: on ? colors.background.secondary : 'transparent' }}>
              <Icon name={TAB_ICONS[t]} size={iconSize.md} selected={on} color={on ? colors.brand.text : colors.text.secondary} />
            </View>
            {compact ? null : (
              <Text variant="label.navigation" color={on ? colors.brand.text : colors.text.secondary} align="center">
                {label}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Scrolling page body, centred and never wider than reading width. */
export function Page({ children, testID, footer }: { children: ReactNode; testID?: string; footer?: ReactNode }) {
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const scroll = (
    <ScrollView
      testID={testID}
      style={{ flex: 1, backgroundColor: colors.background.main }}
      contentContainerStyle={{ flexGrow: 1, paddingVertical: edge }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', gap: parts.page.sectionGap }}>{children}</View>
    </ScrollView>
  );
  if (!footer) return scroll;
  // A page's main action stays in view under the scrolling part (owner 2026-12-03: Post is never scrolled away).
  return (
    <View style={{ flex: 1, backgroundColor: colors.background.main }}>
      {scroll}
      <View style={{ borderTopWidth: borderWidth.hairline, borderTopColor: colors.border.subtle, paddingHorizontal: edge, paddingVertical: space.md }} testID={testID ? `${testID}-footer` : undefined}>
        <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', gap: space.sm }}>{footer}</View>
      </View>
    </View>
  );
}

/** A titled group of rows. */
export function Section({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) {
  const { colors } = useTheme();
  const { edge } = useSpacing();
  return (
    <View style={{ gap: space.xs }}>
      {title ? (
        <View style={{ paddingHorizontal: edge, gap: space.xxs }}>
          <Text variant="heading.card">{title}</Text>
          {hint ? <Text variant="body.secondary" tone="secondary">{hint}</Text> : null}
        </View>
      ) : null}
      <View style={{ borderTopWidth: borderWidth.hairline, borderTopColor: colors.border.subtle }}>{children}</View>
    </View>
  );
}

export function Padded({ children }: { children: ReactNode }) {
  const { edge } = useSpacing();
  return <View style={{ paddingHorizontal: edge, gap: parts.page.stackGap }}>{children}</View>;
}
