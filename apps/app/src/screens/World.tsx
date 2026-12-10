/**
 * World (owner, 2026-12-08, YuhShi 2.0; replaces Home): top to bottom, a greeting, Your YuhShi Exchanges, YuhPassport
 * (private, never ranked), the 247 country and territory pages, missions (no streaks) and the Language Bridge, each one tap from its
 * own screen; YuhHop (instant 1:1 video, owner 2026-12-09) sits above the exchanges. Only real things are shown: an empty part says what comes next instead of inventing content, and
 * nothing is ranked or counted for others. The people you keep up with live in Keep Ups.
 */
import { useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { gradients, parts, space, toCssGradient } from '@yuhshi/tokens';
import { Button, cardLift, Flag, Icon, pressStyle, Row, Skeleton, Text, useReducedMotion, useSpacing, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page, Section, useLargeTitle } from '../components/Chrome';
import { useExchanges, type ExchangeView } from './Yuhshi';
import type { Navigate } from './Shell';

type Stamp = { country: string; kind: string; awardedAt: string };

/** The part of the day for the greeting, from the phone's own clock. */
export function partOfDay(hour: number): 'morning' | 'afternoon' | 'evening' {
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
}

/** The YuhShis that need you or are on their way, newest first, at most three. */
export function waitingFor(list: ExchangeView[]): ExchangeView[] {
  return list.filter((x) => x.next !== null || x.status === 'asked' || x.status === 'matching' || (x.status === 'active' && x.role === 'invited')).slice(0, 3);
}

/** One stamp per country: the countries in your passport, the most recent first. */
export function passportCountries(stamps: Stamp[]): Stamp[] {
  const seen = new Map<string, Stamp>();
  for (const s of [...stamps].sort((a, b) => b.awardedAt.localeCompare(a.awardedAt))) if (!seen.has(s.country)) seen.set(s.country, s);
  return [...seen.values()];
}

export function World({ nav }: { nav: Navigate }) {
  const { w, snap, session } = useApp();
  const { colors } = useTheme();
  const { edge, cardPadding } = useSpacing();
  const reduced = useReducedMotion();
  const largeTitle = useLargeTitle();
  const { list } = useExchanges();
  const [stamps, setStamps] = useState<Stamp[] | null>(null);
  useEffect(() => {
    void session.api.get<{ stamps: Stamp[] }>('/v1/passport').then((r) => setStamps(r.ok ? r.data.stamps : []));
  }, [session]);

  const name = snap.me?.displayName;
  const greeting = w.t(`home.greeting.${partOfDay(new Date().getHours())}`, { name: name ?? '' });
  const waiting = list ? waitingFor(list) : null;
  const countries = stamps ? passportCountries(stamps) : null;
  // The compact rule (owner, 2026-12-02) steps hero padding down with every other card's on very small screens.
  const hero = { borderRadius: parts.hero.radius, padding: cardPadding ?? parts.hero.padding, gap: parts.hero.gap };

  return (
    <Page testID="world" onScrollY={largeTitle.onScrollY}>
      {/* The greeting is the page's heading; the top bar shows "World" only once it has scrolled away (decision 11). */}
      <View style={{ paddingHorizontal: edge, gap: space.xxs }} onLayout={largeTitle.measure} testID="home-greeting-block">
        <Text variant="heading.screen" accessibilityRole="header" testID="home-greeting">{name ? greeting : w.t(`home.greetingPlain.${partOfDay(new Date().getHours())}`)}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('app.tagline')}</Text>
      </View>

      {/* YuhHop (owner, 2026-12-09): instant 1:1 video with someone in another country; free on every plan. */}
      <View
        style={[{ marginHorizontal: edge, backgroundColor: colors.background.card, borderWidth: parts.card.border, borderColor: colors.border.subtle, ...hero }, cardLift(colors.elevation.card)]}
        {...({ dataSet: { part: 'card' } } as object)}
        testID="world-now"
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md, flexWrap: 'wrap' }}>
          <View style={{ width: parts.glass.size, height: parts.glass.size, borderRadius: parts.glass.radius, backgroundColor: colors.background.secondary, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="video" color={colors.brand.text} />
          </View>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 3, gap: space.xxs }}>
            <Text variant="heading.card">{w.t('now.title')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('now.worldHint')}</Text>
          </View>
        </View>
        <Button fullWidth variant="connection" icon="video" label={w.t('now.open')} onPress={() => nav.open('world.now')} testID="open-now" />
      </View>

      <Text variant="heading.section" accessibilityRole="header" style={{ paddingHorizontal: edge }} testID="world-exchanges">{w.t('world.exchanges')}</Text>
      <View
        style={[{ marginHorizontal: edge, backgroundColor: colors.background.card, borderWidth: parts.card.border, borderColor: colors.border.subtle, ...hero }, cardLift(colors.elevation.card)]}
        {...({ dataSet: { part: 'card' } } as object)}
        testID="home-start"
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md, flexWrap: 'wrap' }}>
          <View style={{ width: parts.glass.size, height: parts.glass.size, borderRadius: parts.glass.radius, backgroundColor: colors.background.secondary, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="exchange" color={colors.brand.text} />
          </View>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 3, gap: space.xxs }}>
            <Text variant="heading.card">{w.t('yuhshi.start')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('home.yuhshiHint')}</Text>
          </View>
        </View>
        <Button fullWidth icon="exchange" label={w.t('video.startYuhshi')} onPress={() => nav.open('world.yuhshi')} testID="home-start-yuhshi" />
      </View>

      {waiting === null ? null : waiting.length ? (
        <Section title={w.t('home.waiting')}>
          {waiting.map((x) => (
            <Row
              key={x.id}
              icon="exchange"
              leading={x.partner?.country ? <Flag code={x.partner.country} /> : undefined}
              title={x.partner ? `${x.partner.displayName ?? w.t('video.someone')}${x.partner.country ? ` · ${w.country(x.partner.country)}` : ''}` : w.t('tabs.yuhshi')}
              detail={x.next === 'share' ? w.t('yuhshi.yourTurnShare') : x.next === 'try' ? w.t('yuhshi.yourTurnTry') : x.role === 'invited' ? w.t('home.invited') : w.t('yuhshi.looking')}
              onPress={() => nav.open('world.yuhshi')}
              testID={`home-waiting-${x.id}`}
            />
          ))}
        </Section>
      ) : null}

      <Section>
        <Row icon="exchange" title={w.t('home.allYuhshis')} onPress={() => nav.open('world.yuhshi')} testID="open-yuhshi" />
      </Section>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${w.t('world.passport')}. ${countries ? w.t('home.countries', { n: String(countries.length) }) : ''}`}
        onPress={() => nav.open('world.passport')}
        style={({ pressed }) => [
          { marginHorizontal: edge, backgroundColor: colors.brand.fill, overflow: 'hidden', ...hero },
          pressStyle(pressed, reduced),
        ]}
        testID="open-passport"
      >
        {/* The Fusion gradient marks the Passport (meaningful moments only): a soft light behind, never under words. */}
        <View
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            { position: 'absolute', top: -space.giant, end: -space.giant, width: space.giant * 2.5, height: space.giant * 2.5, borderRadius: parts.glass.radius, backgroundColor: colors.connection.fill, opacity: 0.55 },
            Platform.OS === 'web' ? ({ backgroundImage: toCssGradient(gradients.signature), opacity: 0.7 } as object) : null,
          ]}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Icon name="passport" color={colors.brand.onFill} />
          <Text variant="heading.card" color={colors.brand.onFill}>{w.t('world.passport')}</Text>
        </View>
        {countries === null ? (
          <Skeleton shape="text" rows={2} />
        ) : countries.length ? (
          <>
            <Text variant="data.value" color={colors.brand.onFill} testID="home-countries">{w.t('home.countries', { n: String(countries.length) })}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {countries.slice(0, 12).map((c) => (
                <Flag key={c.country} code={c.country} size={32} ring={colors.brand.onFill} testID={`home-flag-${c.country}`} />
              ))}
            </View>
            <Text variant="body.secondary" color={colors.brand.onFill}>{w.t('home.latestStamp', { country: w.country(countries[0]!.country), date: w.date(countries[0]!.awardedAt) })}</Text>
          </>
        ) : (
          <Text variant="body.secondary" color={colors.brand.onFill} testID="home-passport-empty">{w.t('home.passportEmpty')}</Text>
        )}
      </Pressable>

      <Text variant="meta.footnote" tone="secondary" style={{ paddingHorizontal: edge }} testID="world-passport-private">{w.t('world.passportPrivate')}</Text>

      <Section title={w.t('world.countries')} hint={w.t('world.countriesHint')}>
        <Row icon="map" title={w.t('world.countriesOpen')} onPress={() => nav.open('world.countries')} testID="open-countries" />
      </Section>

      <Section title={w.t('world.missions')}>
        <View style={{ paddingHorizontal: edge, paddingVertical: space.md, flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }} testID="world-missions">
          <Icon name="mission" color={colors.text.secondary} />
          <Text variant="body.secondary" tone="secondary" style={{ flex: 1 }}>{w.t('world.missionsEmpty')}</Text>
        </View>
      </Section>

      <Section title={w.t('world.bridge')} hint={w.t('world.bridgeHint')}>
        <Row icon="phrasebook" title={w.t('world.openBridge')} onPress={() => nav.open('world.phrasebook')} testID="open-phrasebook" />
      </Section>
    </Page>
  );
}
