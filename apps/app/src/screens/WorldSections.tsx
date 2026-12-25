/**
 * World's sections (MVP2, owner 2026-12-16; registers/world.v1.json): a YuhAtlas page for every country and territory,
 * YuhRoots, YuhLingo, YuhDaily and YuhDiscoveries. Every place gets the same page; nothing is ranked or counted by
 * country; videos are the same canonical ones wherever they show (YuhTopics and places).
 */
import { useEffect, useMemo, useState } from 'react';
import { MeetSomeoneNow } from '../calls/MeetNow';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { places } from '@yuhshi/registers';
import { discoveriesFor, world, type WorldArea } from '@yuhshi/registers/world';
import { space } from '@yuhshi/tokens';
import { Choice, Flag, Row, Skeleton, Text, MenuGroup } from '@yuhshi/ui';
import { AdSlot } from '../components/AdSlot';
import { useApp } from '../context';
import { KeepUpThing } from '../components/ThingAlerts';
import { CultureDays, CultureDaysAround } from '../components/CultureDays';
import { FromYuhBlog } from '../components/FromYuhShi';
import { toSentenceCase } from '@yuhshi/registers';
import { Padded, Page, Section } from '../components/Chrome';
import { languageLabel, placeOptions } from '../lists';
import { requestWatch } from '../viewer-bus';
import { choosePlace, chosenPlace, openMeetWith } from '../world-bus';
import { openExplore } from '../explore-bus';
import type { Navigate } from './Shell';

const EVERYWHERE = 'everywhere';
const placeOf = (code: string) => places.find((p) => p.code === code);

/** A currency's name in the reader's language, or its code where the device has none; in sentence case (rule 43). */
function currencyName(code: string, lang: string): string {
  try {
    return toSentenceCase(new Intl.DisplayNames([lang], { type: 'currency' }).of(code) ?? code);
  } catch {
    return code;
  }
}

/** The time now in a place, in the reader's own way of writing times. */
function localTime(zone: string, lang: string, now: Date): string | null {
  try {
    return new Intl.DateTimeFormat(lang, { timeStyle: 'short', timeZone: zone }).format(now);
  } catch {
    return null;
  }
}

/** Opens a place's YuhAtlas page. */
export function openPlace(nav: Navigate, code: string): void {
  choosePlace(code);
  nav.open('world.country');
}

/** A place's YuhAtlas page: overview, then one tap to its everyday life, culture, people, discoveries and exchanges. */
export function CountryPage({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  const [code] = useState(chosenPlace);
  const p = code ? placeOf(code) : undefined;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!p) {
    return (
      <Page testID="country">
        <Section>
          <Row icon="map" title={w.t('world.countriesOpen')} onPress={() => nav.open('world.countries')} testID="country-choose" />
        </Section>
      </Page>
    );
  }
  const times = [...new Set(p.timeZones.map((z) => localTime(z, w.lang, now)).filter((t): t is string => !!t))];
  const play = (topics: string[] | null) => {
    requestWatch(topics ? { kind: 'topic', topics, country: p.code } : { kind: 'country', country: p.code });
    nav.switchTo('discover');
  };
  return (
    <Page testID="country">
      <Padded>
        {/* The flag sits above the name, so a long name keeps the whole width at any text size. */}
        <View style={{ gap: space.sm, paddingTop: space.md }}>
          <Flag code={p.code} size={48} />
          <View style={{ gap: space.xxs }}>
            <Text variant="heading.screen" accessibilityRole="header" testID="country-name">{w.country(p.code)}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t(p.kind === 'territory' ? 'atlas.territory' : 'atlas.country')}</Text>
          </View>
          <View style={{ alignItems: 'flex-start' }}><KeepUpThing target="place" id={p.code} name={w.country(p.code)} /></View>
          {/* The country window (YuhAds, registers/ads.v1.json). */}
          <AdSlot nav={nav} place="country" country={p.code} />
        </View>
      </Padded>
      <Section title={w.t('atlas.overview')}>
        <Padded>
          <View style={{ gap: space.xs, paddingVertical: space.md }} testID="country-overview">
            {p.languages.length ? <Text variant="body.primary">{w.t('atlas.languages', { list: p.languages.map((l) => languageLabel(l, w.lang)).join(', ') })}</Text> : null}
            {p.currencies.length ? <Text variant="body.primary">{w.t('atlas.currencies', { list: p.currencies.map((c) => currencyName(c, w.lang)).join(', ') })}</Text> : null}
            {times.length ? <Text variant="body.primary" testID="country-time">{w.t('atlas.localTime', { list: times.join(' · ') })}</Text> : null}
          </View>
        </Padded>
      </Section>
      <CultureDays place={p.code} nav={nav} />
      <Section title={w.t('atlas.explore')}>
        <MenuGroup>
        <Row icon="play" title={w.t('atlas.everyday')} detail={w.t('atlas.everydayHint')} onPress={() => play(null)} testID="country-everyday" />
        <Row icon="play" title={w.t('world.section.roots')} detail={w.t('atlas.cultureHint')} onPress={() => play(world.roots.areas.flatMap((a) => a.topics))} testID="country-culture" />
        <Row
          icon="friends"
          title={w.t('atlas.people')}
          detail={w.t('atlas.peopleHint')}
          onPress={() => {
            openMeetWith({ country: p.code });
            nav.open('discover.meet');
          }}
          testID="country-people"
        />
        {/* YuhHop's place on each country page (B9): starts YuhHop with this country chosen; never on your own. */}
        <MeetSomeoneNow open={() => nav.open('world.now')} country={p.code} testID="country-meet-now" />
        <Row icon="map" title={w.t('explore.countryRow')} detail={w.t('explore.countryHint')} onPress={() => openExplore(nav, p.code)} testID="country-explore" />
        <Row icon="exchange" title={w.t('exchanges.start')} onPress={() => nav.open('discover.exchange')} testID="country-exchange" />
        </MenuGroup>
      </Section>
      {/* YuhBlog posts about this place (registers/blog.v1.json automation: atlas-help-assist-links). */}
      <FromYuhBlog query={`country=${p.code}`} testID="country-blog" />
    </Page>
  );
}

/** YuhRoots and YuhDaily: areas that each play their YuhTopics in Discover, from everywhere or one chosen place. */
function Areas({ nav, areas, testID, intro, kind }: { nav: Navigate; areas: readonly WorldArea[]; testID: string; intro: WordKey; kind: 'roots' | 'daily' }) {
  const { w } = useApp();
  const [where, setWhere] = useState<string>(EVERYWHERE);
  const options = useMemo(() => [{ value: EVERYWHERE, label: w.t('world.everywhere') }, ...placeOptions(w, w.lang)], [w]);
  return (
    <>
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t(intro)}</Text>
          <Choice first={[EVERYWHERE]}
            label={w.t('world.from')}
            value={where}
            onChange={setWhere}
            options={options}
            layout="menu"
            search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }}
            flush
            testID={`${testID}-where`}
          />
        </View>
      </Padded>
      <Section>
        {areas.map((a) => (
          <Row
            key={a.id}
            icon="play"
            title={w.t(`${kind}.${a.id}` as WordKey)}
            onPress={() => {
              requestWatch({ kind: 'topic', topics: a.topics, ...(where !== EVERYWHERE ? { country: where } : {}) });
              nav.switchTo('discover');
            }}
            testID={`${testID}-${a.id}`}
          />
        ))}
      </Section>
    </>
  );
}

export function YuhRoots({ nav }: { nav: Navigate }) {
  return (
    <Page testID="roots">
      <Areas nav={nav} areas={world.roots.areas} testID="roots" intro="roots.intro" kind="roots" />
      <CultureDaysAround nav={nav} />
    </Page>
  );
}

export function YuhDaily({ nav }: { nav: Navigate }) {
  return (
    <Page testID="daily">
      <Areas nav={nav} areas={world.daily.areas} testID="daily" intro="daily.intro" kind="daily" />
    </Page>
  );
}

/** YuhLingo: phrases, people to practise with, language videos; the Language Bridge translates everywhere. */
export function YuhLingo({ nav }: { nav: Navigate }) {
  const { w, snap } = useApp();
  const mine = snap.me?.languages ?? [];
  return (
    <Page testID="lingo">
      <Padded>
        <Text variant="body.secondary" tone="secondary" style={{ paddingTop: space.md }}>{w.t('lingo.intro')}</Text>
      </Padded>
      <Section>
        <Row icon="phrasebook" title={w.t('lingo.phrases')} detail={w.t('world.bridgeHint')} onPress={() => nav.open('world.phrasebook')} testID="lingo-phrases" />
        <Row
          icon="play"
          title={w.t('lingo.videos')}
          onPress={() => {
            requestWatch({ kind: 'topic', topics: world.lingo.topics });
            nav.switchTo('discover');
          }}
          testID="lingo-videos"
        />
        <Row icon="friends" title={w.t('lingo.practise')} onPress={() => nav.open('discover.meet')} testID="lingo-practise" />
      </Section>
      {mine.length ? (
        <Section title={w.t('lingo.yours')} hint={w.t('lingo.yoursHint')}>
          {mine.map((l) => (
            <Row
              key={l}
              icon="friends"
              title={languageLabel(l, w.lang)}
              onPress={() => {
                openMeetWith({ language: l });
                nav.open('discover.meet');
              }}
              testID={`lingo-language-${l}`}
            />
          ))}
        </Section>
      ) : null}
    </Page>
  );
}

/** YuhDiscoveries: a fresh handful each day of places you have not discovered yet; YuhPassport keeps the record. */
export function YuhDiscoveries({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [discovered, setDiscovered] = useState<string[] | null>(null);
  useEffect(() => {
    void session.api.get<{ stamps: Array<{ country: string }> }>('/v1/passport').then((r) => setDiscovered(r.ok ? [...new Set(r.data.stamps.map((s) => s.country))] : []));
  }, [session]);
  const today = new Date().toISOString().slice(0, 10);
  const picks = discovered ? discoveriesFor(places.map((p) => p.code), discovered, today, snap.me?.userId ?? 'guest') : null;
  return (
    <Page testID="discoveries">
      <Padded>
        <View style={{ gap: space.xs, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('discoveries.intro')}</Text>
        </View>
      </Padded>
      {picks === null ? (
        <View style={{ paddingVertical: space.md }}>
          <Skeleton shape="list" />
        </View>
      ) : picks.length === 0 ? (
        <Padded>
          <Text variant="body.primary" testID="discoveries-all">{w.t('discoveries.all')}</Text>
        </Padded>
      ) : (
        <Section>
          {picks.map((code) => {
            const p = placeOf(code)!;
            return (
              <Row
                key={code}
                leading={<Flag code={code} />}
                title={w.country(code)}
                detail={[w.t(p.kind === 'territory' ? 'atlas.territory' : 'atlas.country'), p.languages.slice(0, 3).map((l) => languageLabel(l, w.lang)).join(', ')].filter(Boolean).join(' · ')}
                onPress={() => openPlace(nav, code)}
                testID={`discovery-open-${code}`}
              />
            );
          })}
        </Section>
      )}
      <Section>
        <Row icon="passport" title={w.t('world.passport')} detail={w.t('discoveries.passport')} onPress={() => nav.open('world.passport')} testID="discoveries-passport" />
      </Section>
    </Page>
  );
}
