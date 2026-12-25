import type { ReactNode } from 'react';
import { countryPack } from '@yuhshi/registers';
import { EmptyState, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page } from '../components/Chrome';
/** The sections with empty states: Home's and Watch (their word keys keep their first names). */
type Area = 'discover' | 'yuhshi' | 'phrasebook';
const ICONS: Record<Area, IconName> = { discover: 'discover', yuhshi: 'exchange', phrasebook: 'phrasebook' };

/**
 * A tab home before its features open: what will appear here, honestly. Where the person's country is not
 * open yet, the register's "country not open yet" state says so (Placeholder Framework, YuhShi kinds).
 */
export function TabHome({ tab, top }: { tab: Area; top?: ReactNode }) {
  const { w } = useApp();
  return (
    <Page testID={`tab-home-${tab}`}>
      {top}
      {/* The Phrasebook says what is in it, or that nothing is, by itself (MyPhrases). */}
      {tab === 'phrasebook' ? null : <EmptyState kind="first-use" icon={ICONS[tab]} title={w.t(`empty.${tab}.title`)} body={w.t(`empty.${tab}.body`)} />}
      <CountryState />
    </Page>
  );
}

/** Where YuhShi is not open yet, or can't be by law: that is said in one place. Nothing where it is open. */
export function CountryState() {
  const { w, country } = useApp();
  const status = country ? countryPack(country).status : 'notOpenYet';
  return (
    <>
      {country && status === 'notOpenYet' ? (
        <EmptyState kind="country-not-open-yet" icon="map" title={w.t('empty.notOpen.title', { country: w.country(country) })} body={w.t('empty.notOpen.body')} />
      ) : null}
      {country && status === 'unavailableByLaw' ? (
        <EmptyState kind="unavailable-by-law" icon="safety" title={w.t('empty.byLaw.title', { country: w.country(country) })} body={w.t('empty.byLaw.body')} />
      ) : null}
    </>
  );
}
