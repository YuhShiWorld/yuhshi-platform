/**
 * Home (owner, 2026-12-03; new look 2026-12-08, Hybrid Premium Layout V1): the first button of the bottom bar.
 * A greeting with the display name, Start a YuhShi, the YuhShis waiting for you, your Passport, the people you keep
 * up with and the Phrasebook, each one tap from its own screen. Only real things are shown: an empty part says what
 * comes next instead of inventing content, and nothing is ranked or counted for others.
 */
import { useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { gradients, parts, space, toCssGradient } from '@yuhshi/tokens';
import { Button, cardLift, Flag, Icon, PersonName, pressStyle, Row, Skeleton, Text, useReducedMotion, useSpacing, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page, Section, useLargeTitle } from '../components/Chrome';
import { requestWatch } from '../viewer-bus';
import { useExchanges, type ExchangeView } from './Yuhshi';
import type { Navigate } from './Shell';

type Stamp = { country: string; kind: string; awardedAt: string };
type Creator = { userId: string; displayName: string | null; username: string | null };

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

export function Home({ nav }: { nav: Navigate }) {
  const { w, snap, session } = useApp();
  const { colors } = useTheme();
  const { edge, cardPadding } = useSpacing();
  const reduced = useReducedMotion();
  const largeTitle = useLargeTitle();
  const { list } = useExchanges();
  const [stamps, setStamps] = useState<Stamp[] | null>(null);
  const [keeping, setKeeping] = useState<Creator[] | null>(null);
  useEffect(() => {
    void session.api.get<{ stamps: Stamp[] }>('/v1/passport').then((r) => setStamps(r.ok ? r.data.stamps : []));
    void session.api.get<{ keepingUpWith: Creator[] }>('/v1/me/keep-up').then((r) => setKeeping(r.ok ? r.data.keepingUpWith : []));
  }, [session]);

  const name = snap.me?.displayName;
  const greeting = w.t(`home.greeting.${partOfDay(new Date().getHours())}`, { name: name ?? '' });
  const waiting = list ? waitingFor(list) : null;
  const countries = stamps ? passportCountries(stamps) : null;
  const offline = snap.connection === 'offline';
  // The compact rule (owner, 2026-12-02) steps hero padding down with every other card's on very small screens.
  const hero = { borderRadius: parts.hero.radius, padding: cardPadding ?? parts.hero.padding, gap: parts.hero.gap };

  return (
    <Page testID="home" onScrollY={largeTitle.onScrollY}>
      {/* The greeting is the page's heading; the top bar shows "Home" only once it has scrolled away (decision 11). */}
      <View style={{ paddingHorizontal: edge, gap: space.xxs }} onLayout={largeTitle.measure} testID="home-greeting-block">
        <Text variant="heading.screen" accessibilityRole="header" testID="home-greeting">{name ? greeting : w.t(`home.greetingPlain.${partOfDay(new Date().getHours())}`)}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('app.tagline')}</Text>
      </View>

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
        <Button fullWidth icon="exchange" label={w.t('video.startYuhshi')} onPress={() => nav.open('home.yuhshi')} testID="home-start-yuhshi" />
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
              onPress={() => nav.open('home.yuhshi')}
              testID={`home-waiting-${x.id}`}
            />
          ))}
        </Section>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${w.t('home.passport')}. ${countries ? w.t('home.countries', { n: String(countries.length) }) : ''}`}
        onPress={() => nav.open('home.passport')}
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
          <Text variant="heading.card" color={colors.brand.onFill}>{w.t('home.passport')}</Text>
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

      <Section title={w.t('tabs.keepups')} hint={w.t('keepups.hint')}>
        <View style={{ paddingHorizontal: edge, paddingVertical: space.md, gap: space.md }}>
          {keeping === null ? (
            <Skeleton shape="list" rows={2} />
          ) : keeping.length ? (
            <>
              {keeping.slice(0, 3).map((c) => (
                <PersonName key={c.userId} displayName={c.displayName} username={c.username} fallback={w.t('video.someone')} />
              ))}
              <Button
                fullWidth
                variant="secondary"
                icon="video"
                label={w.t('keepups.watch')}
                disabled={offline}
                onPress={() => {
                  requestWatch({ kind: 'keep-up' });
                  nav.switchTo('discover');
                }}
                testID="home-keepups-watch"
              />
            </>
          ) : (
            <Text variant="body.secondary" tone="secondary" testID="home-keepups-none">{w.t('video.keepingNone')}</Text>
          )}
        </View>
      </Section>

      <Section title={w.t('tabs.phrasebook')} hint={w.t('home.phrasebookHint')}>
        <Row icon="phrasebook" title={w.t('home.openPhrasebook')} onPress={() => nav.open('home.phrasebook')} testID="open-phrasebook" />
      </Section>

      <Section>
        <Row icon="exchange" title={w.t('home.allYuhshis')} onPress={() => nav.open('home.yuhshi')} testID="open-yuhshi" />
      </Section>
    </Page>
  );
}
