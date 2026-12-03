import type { ReactNode } from 'react';
import { countryPack } from '@yuhshi/registers';
import { EmptyState, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page } from '../components/Chrome';
import type { Tab } from '../nav';

const ICONS: Record<Exclude<Tab, 'profile'>, IconName> = { world: 'passport', discover: 'discover', yuhshi: 'exchange', phrasebook: 'phrasebook' };

/**
 * A tab home before its features open: what will appear here, honestly. Where the person's country is not
 * open yet, the register's "country not open yet" state says so (Placeholder Framework, Yuhshi kinds).
 */
export function TabHome({ tab, top }: { tab: Exclude<Tab, 'profile'>; top?: ReactNode }) {
  const { w, country } = useApp();
  const status = country ? countryPack(country).status : 'notOpenYet';
  return (
    <Page testID={`tab-home-${tab}`}>
      {top}
      <EmptyState kind="first-use" icon={ICONS[tab]} title={w.t(`empty.${tab}.title`)} body={w.t(`empty.${tab}.body`)} />
      {country && status === 'notOpenYet' ? (
        <EmptyState kind="country-not-open-yet" icon="map" title={w.t('empty.notOpen.title', { country: w.country(country) })} body={w.t('empty.notOpen.body')} />
      ) : null}
      {country && status === 'unavailableByLaw' ? (
        <EmptyState kind="unavailable-by-law" icon="safety" title={w.t('empty.byLaw.title', { country: w.country(country) })} body={w.t('empty.byLaw.body')} />
      ) : null}
    </Page>
  );
}
