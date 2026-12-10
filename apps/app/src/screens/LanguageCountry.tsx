import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { chooseableLanguages, languageInfo } from '@yuhshi/i18n';
import { currencies, currencyFor } from '@yuhshi/registers';
import { Banner, Choice, Text, TextField } from '@yuhshi/ui';
import { space } from '@yuhshi/tokens';
import { useApp } from '../context';
import { withConfirm } from '../components/Confirm';
import { Padded, Section } from '../components/Chrome';
import { PREVIEW } from '../settings';

const CODES = Object.keys((currencies as { countries: Record<string, unknown> }).countries);

/** Language and country: separate choices. The currency follows the country only (owner rule). All 247 countries and territories are listed equally. */
export function LanguageCountry() {
  const { w, lang, setLang, country, setCountry, restartNeeded, platform, session, snap } = useApp();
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
  const [query, setQuery] = useState('');
  const languages = chooseableLanguages(PREVIEW);
  const countries = useMemo(() => {
    const collator = new Intl.Collator(lang);
    return CODES.map((code) => ({ code, name: w.country(code) })).sort((a, b) => collator.compare(a.name, b.name));
  }, [w, lang]);
  const q = query.trim().toLocaleLowerCase(lang);
  const shown = q ? countries.filter((c) => c.name.toLocaleLowerCase(lang).includes(q) || c.code.toLowerCase() === q) : countries;

  return (
    <View style={{ gap: space.xxl }}>
      <Section title={w.t('language.title')}>
        <Choice
          label={w.t('language.title')}
          value={lang}
          onChange={setLang}
          testID="language"
          options={languages.map((l) => ({ value: l.code, label: l.autonym, lang: l.code, ...(l.tested ? {} : { hint: w.t('language.testing') }) }))}
        />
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
        <Padded>
          <TextField label={w.t('country.search')} value={query} onChangeText={setQuery} autoCorrect={false} autoCapitalize="none" testID="country-search" />
        </Padded>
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
        {shown.length ? (
          <Choice label={w.t('country.title')} value={country} onChange={(c) => void chooseCountry(c)} testID="country" options={shown.map((c) => ({ value: c.code, label: c.name }))} />
        ) : (
          <Padded>
            <Text variant="body.secondary" tone="secondary">{w.t('country.noResults', { query })}</Text>
          </Padded>
        )}
      </Section>
    </View>
  );
}

export function languageLabel(lang: string) {
  return languageInfo(lang).autonym;
}
