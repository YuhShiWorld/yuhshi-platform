/**
 * Countries (World, owner 2026-12-08): all 247 countries and territories (owner, 2026-12-10) in the reader's own alphabetical order, never ranked or
 * ordered by size, members or money. Search finds a country by its name in your language or in English, or by its
 * two-letter code. Choosing one plays YuhGlints from there in Discover; its own page (culture, phrases, missions)
 * fills in on the same template with the country pages (W6).
 */
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { parts, space } from '@yuhshi/tokens';
import { countriesAlphabetical } from '@yuhshi/geo';
import { Flag, KeyboardGroup, Row, Text, TextField } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page, Padded, Section } from '../components/Chrome';
import { requestWatch } from '../viewer-bus';
import type { Navigate } from './Shell';

/** Lower case without accents, so "cote" finds "Côte d’Ivoire". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

/** The countries matching a search, in the list's own order (names first, then English names, then codes). */
export function findCountries(list: ReadonlyArray<{ code: string; name: string; englishName: string }>, query: string) {
  const q = fold(query.trim());
  if (!q) return [...list];
  return list.filter((c) => fold(c.name).includes(q) || fold(c.englishName).includes(q) || c.code.toLowerCase() === q);
}

export function Countries({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  const [query, setQuery] = useState('');
  const all = useMemo(() => countriesAlphabetical(w.lang).map((c) => ({ ...c, name: w.country(c.code) })), [w]);
  const found = useMemo(() => findCountries(all, query), [all, query]);
  return (
    <Page testID="countries">
      {/* The search and its countries are one group: the list shows under it above the keyboard (rule "keyboard"). */}
      <KeyboardGroup style={{ gap: parts.page.sectionGap }}>
      <Padded>
        <View style={{ paddingTop: space.md, gap: space.xs }}>
          <TextField label={w.t('countries.search')} value={query} onChangeText={setQuery} autoCorrect={false} autoCapitalize="none" accessibilityHint={w.tn('countries.count', found.length)} testID="countries-query" />
          <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="countries-count">{w.tn('countries.count', found.length)}</Text>
        </View>
      </Padded>
      <Section>
        {found.length ? (
          found.map((c) => (
            <Row
              key={c.code}
              leading={<Flag code={c.code} />}
              title={c.name}
              detail={w.t('countries.watch', { country: c.name })}
              onPress={() => {
                requestWatch({ kind: 'country', country: c.code });
                nav.switchTo('discover');
              }}
              testID={`country-${c.code}`}
            />
          ))
        ) : (
          <Padded>
            <Text variant="body.secondary" tone="secondary" style={{ paddingVertical: space.md }} testID="countries-none">{w.t('countries.none', { q: query.trim() })}</Text>
          </Padded>
        )}
      </Section>
      </KeyboardGroup>
    </Page>
  );
}
