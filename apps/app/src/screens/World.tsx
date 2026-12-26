/**
 * World (owner, 2026-12-08, YuhShi 2.0; replaces Home): top to bottom, a greeting, a link to Your Exchanges (now in Discover, MVP2), YuhPassport
 * (private, never ranked), the 248 country and territory pages, missions (no streaks) and the Language Bridge, each one tap from its
 * own screen; YuhHop (instant 1:1 video, owner 2026-12-09) sits above the exchanges. Only real things are shown: an empty part says what comes next instead of inventing content, and
 * nothing is ranked or counted for others. The people you keep up with live in Keep Ups.
 */
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { gradients, parts, space, toCssGradient } from '@yuhshi/tokens';
import { Button, cardLift, Flag, Icon, pressStyle, Row, Skeleton, Text, useReducedMotion, useSpacing, useTheme, MenuGroup } from '@yuhshi/ui';
import { DayCard } from '../components/DayCard';
import { WorldDaysCard } from './WorldDays';
import { useApp } from '../context';
import { Page, Section, useLargeTitle } from '../components/Chrome';
import { useExchanges, type ExchangeView } from './Yuhshi';
import { exchangeArea } from './DiscoverSections';
import { openExplore } from '../explore-bus';
import { usePassport } from '../passport';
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
  const { w, snap, prefs } = useApp();
  const { colors } = useTheme();
  const { edge, cardPadding } = useSpacing();
  const reduced = useReducedMotion();
  const largeTitle = useLargeTitle();
  const { list } = useExchanges();
  // Simple mode (registers/simple.v1.json): fewer services on the page, all of them one tap away.
  const [whole, setWhole] = useState(false);
  const less = prefs.simple === true && !whole;
  const { data: passport, failed } = usePassport();
  const stamps = passport?.stamps ?? null;

  const name = snap.me?.displayName;
  const greeting = w.t(`home.greeting.${partOfDay(new Date().getHours())}`, { name: name ?? '' });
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

      {/* YuhShi Day (L37). */}
      <DayCard nav={nav} always />
      {/* A country that has just opened, or two cities sharing a day (rule "world-days"); nothing otherwise. */}
      <WorldDaysCard nav={nav} />

      {/* YuhHop (owner, 2026-12-09): instant 1:1 video with someone in another country; free on every plan. */}
      <View
        style={[{ marginHorizontal: edge, backgroundColor: colors.background.card, borderWidth: parts.card.border, borderColor: colors.border.subtle, ...hero }, cardLift(colors.elevation.card)]}
        {...({ dataSet: { part: 'card' } } as object)}
        testID="world-now"
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md, flexWrap: 'wrap' }}>
          <View style={{ width: parts.glass.size, height: parts.glass.size, borderRadius: parts.glass.radius, backgroundColor: colors.background.secondary, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="yuh-hop" color={colors.brand.text} />
          </View>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 3, gap: space.xxs }}>
            <Text variant="heading.card">{w.t('now.title')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('now.worldHint')}</Text>
          </View>
        </View>
        <Button fullWidth variant="connection" icon="yuh-hop" label={w.t('now.open')} onPress={() => nav.open('world.now')} testID="open-now" />
      </View>

      {/* World's sections in the MVP2 order (5.1 to 5.8); YuhSpace joins when it is built. */}
      <Section title={w.t('world.explore')}>
        <MenuGroup order={{ fixed: 'locked' }}>
        {less ? (
          <>
            <Row icon="yuh-atlas" title={w.t('world.section.atlas')} detail={w.t('world.atlasHint')} onPress={() => nav.open('world.countries')} testID="open-countries" />
            <Row icon="yuh-lingo" title={w.t('world.section.lingo')} detail={w.t('world.lingoHint')} onPress={() => nav.open('world.lingo')} testID="open-lingo" />
            <Row icon="events" title={w.t('world.section.events')} detail={w.t('world.eventsHint')} onPress={() => nav.open('world.events')} testID="open-events" />
            <Row icon="yuh-discoveries" title={w.t('world.section.discoveries')} detail={w.t('world.discoveriesHint')} onPress={() => nav.open('world.discoveries')} testID="open-discoveries" />
            <Row icon="more" title={w.t('simple.all')} onPress={() => setWhole(true)} testID="world-show-all" />
          </>
        ) : (
          <>
            <Row icon="yuh-atlas" title={w.t('world.section.atlas')} detail={w.t('world.atlasHint')} onPress={() => nav.open('world.countries')} testID="open-countries" />
            <Row icon="yuh-roots" title={w.t('world.section.roots')} detail={w.t('world.rootsHint')} onPress={() => nav.open('world.roots')} testID="open-roots" />
            <Row icon="yuh-lingo" title={w.t('world.section.lingo')} detail={w.t('world.lingoHint')} onPress={() => nav.open('world.lingo')} testID="open-lingo" />
            <Row icon="yuh-daily" title={w.t('world.section.daily')} detail={w.t('world.dailyHint')} onPress={() => nav.open('world.daily')} testID="open-daily" />
            <Row icon="yuh-space" title={w.t('world.section.space')} detail={w.t('world.spaceHint')} onPress={() => nav.open('world.spaces')} testID="open-spaces" />
            <Row icon="events" title={w.t('world.section.events')} detail={w.t('world.eventsHint')} onPress={() => nav.open('world.events')} testID="open-events" />
            <Row icon="yuh-explore" title={w.t('explore.title')} detail={w.t('explore.about')} onPress={() => openExplore(nav)} testID="open-explore" />
            {/* One mission system (MVP2 5.7): the same YuhMissions as in Discover, never a copy. */}
            <View testID="world-missions">
              <Row icon="mission" title={w.t('discover.section.missions')} detail={w.t('world.missionsNow')} onPress={() => nav.open('discover.missions')} testID="open-missions" />
            </View>
            <Row icon="yuh-discoveries" title={w.t('world.section.discoveries')} detail={w.t('world.discoveriesHint')} onPress={() => nav.open('world.discoveries')} testID="open-discoveries" />
            <Row icon="friends" title={w.t('round.title')} detail={w.t('places.world.group')} onPress={() => nav.open('world.group')} testID="open-group" />
            <Row icon="world" title={w.t('spin.title')} detail={w.t('places.world.spin')} onPress={() => nav.open('world.spin')} testID="open-spin" />
            <Row icon="idea" title={w.t('quiz.title')} detail={w.t('places.world.quiz')} onPress={() => nav.open('world.quiz')} testID="open-quiz" />
          </>
        )}
        </MenuGroup>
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
        {failed ? <Text variant="body.secondary" color={colors.brand.onFill} testID="home-passport-problem">{w.t('home.couldntLoad')}</Text> : countries === null ? (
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

      {/* Exchanges moved to Discover › YuhExchanges (MVP2, owner 2026-12-16); this short link stays while people learn the way. */}
      <Section title={w.t('world.yourExchanges')} hint={w.t('world.yourExchangesHint')}>
        <View testID="world-exchanges">
          <Row
            icon="exchange"
            title={w.t('discover.section.exchanges')}
            detail={list && list.some((x) => exchangeArea(x) === 'waiting') ? w.t('exchanges.area.waiting') : undefined}
            onPress={() => nav.open('discover.exchanges')}
            testID="open-exchanges"
          />
        </View>
      </Section>

    </Page>
  );
}
