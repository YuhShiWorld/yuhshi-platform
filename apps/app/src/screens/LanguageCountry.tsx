import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { languageInfo, type WordKey } from '@yuhshi/i18n';
import { currencyFor } from '@yuhshi/registers';
import { CALENDAR_IDS, calendarOfPlace, type CalendarChoice } from '@yuhshi/registers/calendars';
import { Banner, Choice, Text } from '@yuhshi/ui';
import { space } from '@yuhshi/tokens';
import { useApp } from '../context';
import { withConfirm } from '../components/Confirm';
import { Padded, Section } from '../components/Chrome';
import { YourWords } from '../components/Phrases';
import { PREVIEW } from '../settings';
import { appLanguageOptions, placeOptions } from '../lists';

/**
 * Language and country: separate choices. The currency follows the country only (owner rule). All 248 countries and
 * territories and all 122 languages are listed equally, each with its honest readiness (owner, 2026-12-10).
 */
export function LanguageCountry() {
  const { w, lang, setLang, country, setCountry, restartNeeded, platform, session, snap, prefs, setPrefs } = useApp();
  const [missing, setMissing] = useState(false);
  const [accountNote, setAccountNote] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  // Signed in, the chosen country is also the passport country (stamps, matching), at most once every 90 days.
  const chooseCountry = async (c: string) => {
    setCountry(c);
    if (snap.status !== 'signed-in') return;
    // Changing the country you live in asks "Confirm it's you" and waits 90 days (owner, 2026-12-09).
    const r = await withConfirm(() => session.api.post('/v1/me/country', { country: c }));
    if (r.ok) {
      setAccountNote(snap.me?.country && snap.me.country !== c ? { tone: 'success', text: w.t('country.accountChanged', { country: w.country(c) }) } : null);
      await session.refreshMe();
    } else setAccountNote({ tone: 'warning', text: r.kind === 'offline' ? w.t('yuhshi.offline') : (r.message ?? w.t('common.somethingWrong')) });
  };
  const languages = useMemo(() => appLanguageOptions(w, PREVIEW), [w]);
  const own = calendarOfPlace(country);
  const countries = useMemo(() => placeOptions(w, lang), [w, lang]);
  // Your own first (rule "menu-order"): your language and your phone's, then all 122 A–Z; your country, then all A–Z.
  const ownLanguages = useMemo(() => {
    let phone = '';
    try {
      phone = new Intl.DateTimeFormat().resolvedOptions().locale.split('-')[0] ?? '';
    } catch {
      phone = '';
    }
    return [...new Set([lang, languages.some((l) => l.value === phone) ? phone : ''].filter(Boolean))];
  }, [lang, languages]);

  return (
    <View style={{ gap: space.xxl }}>
      <Section title={w.t('language.title')}>
        <Choice
          label={w.t('language.title')}
          value={lang}
          onChange={(l) => {
            setMissing(false);
            void setLang(l).then((here) => setMissing(!here));
          }}
          testID="language"
          options={languages}
          first={ownLanguages}
          jumpLabel={w.t('menu.jump')}
          search={{ label: w.t('language.search'), empty: (query) => w.t('language.noResults', { query }) }}
        />
        {missing ? (
          <Padded>
            <Banner tone="warning" icon="offline" message={w.t('language.needsConnection')} testID="language-missing" />
          </Padded>
        ) : null}
        {restartNeeded ? (
          <Padded>
            <Banner tone="info" icon="translate" message={w.t('language.restart')} action={{ label: w.t('language.restartNow'), onPress: platform.restart }} />
          </Padded>
        ) : null}
      </Section>
      <Section title={w.t('country.title')} hint={w.t('country.hint')}>
        {country ? (
          <Padded>
            <Text variant="body.secondary" testID="prices-in">
              {w.country(country)} · {w.t('country.pricesIn', { currency: currencyFor(country) })}
            </Text>
          </Padded>
        ) : null}
        {accountNote ? (
          <Padded>
            <Banner tone={accountNote.tone} icon="passport" message={accountNote.text} testID="country-account" />
          </Padded>
        ) : null}
        {snap.me?.changes?.countryNext ? (
          <Padded>
            <Text variant="meta.footnote" tone="secondary" testID="country-next">{w.t('edits.countryNext', { date: w.date(snap.me.changes.countryNext) })}</Text>
          </Padded>
        ) : null}
        <Choice
          label={w.t('country.title')}
          value={country}
          onChange={(c) => void chooseCountry(c)}
          testID="country"
          options={countries}
          first={country ? [country] : []}
          jumpLabel={w.t('menu.jump')}
          search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }}
        />
      </Section>
      <Section title={w.t('calendar.title')} hint={w.t('calendar.hint')}>
        <Choice<CalendarChoice>
          label={w.t('calendar.title')}
          value={prefs.calendar ?? 'place'}
          onChange={(calendar) => setPrefs({ calendar })}
          first={['place', 'none']}
          options={[
            { value: 'place', label: own ? w.t('calendar.place', { calendar: w.t(`calendar.${own}` as WordKey) }) : w.t('calendar.placeNone') },
            { value: 'none', label: w.t('calendar.none') },
            ...CALENDAR_IDS.map((c) => ({ value: c, label: w.t(`calendar.${c}` as WordKey) })),
          ]}
          testID="calendar"
        />
        <Padded>
          <Text variant="body.secondary" tone="secondary" testID="calendar-today">{w.t('calendar.today', { date: w.date(new Date(), { dateStyle: 'long' }) })}</Text>
        </Padded>
      </Section>
      {/* RATING creator choices: whether your words are translated for others, words kept as written, where shown. */}
      <Section title={w.t('mine.title')}>
        <Padded>
          <YourWords />
        </Padded>
      </Section>
    </View>
  );
}

export function languageLabel(lang: string) {
  return languageInfo(lang).autonym;
}
