import type { Metadata } from 'next';
import { planNames, planPrices } from '@yuhshi/contracts';
import { words } from '@yuhshi/i18n';
import { events as E } from '@yuhshi/registers/events';
import { listPriceCents } from '@yuhshi/registers/billing';
import { PriceCard, PricePage, type PriceProps } from '../../../../components/PricePage';
import styles from '../../../../components/pricing.module.css';
import { metadataFor } from '../../../../lib/seo';

export const dynamic = 'force-dynamic';
export const generateMetadata = async ({ params }: PriceProps): Promise<Metadata> => metadataFor('yuhaddon', (await params).lang);

/** yuhshi.com/pricing/extras: the YuhAddons that can be bought today; the others join this page when they can. */
export default function Extras(props: PriceProps) {
  const a = planPrices.addon;
  return (
    <PricePage {...props} pageId="yuhaddon" title="YuhAddon" lead="Extras you buy one at a time, only when you need them. They never renew.">
      {(p, lang) => {
        const w = words(lang);
        const once = (cents: number) => w.t('plans.once', { price: p.say(listPriceCents(cents, p.band)) });
        return (
          <ul className={styles.cards}>
            <PriceCard name={planNames.addon.liveHours} prices={[once(a.liveHours.price)]} points={[`${w.number(a.liveHours.hours)} more hours of YuhPub`, 'Yours until you have used them', 'For YuhPass Plus and above']} />
            <PriceCard name={planNames.addon.eventExtras} prices={[once(a.eventExtras)]} points={['For one YuhEvent you host', `Room for ${w.number(E.capacity.withEventExtras)} people instead of ${w.number(E.capacity.free)}`, 'A recording of the event']} />
          </ul>
        );
      }}
    </PricePage>
  );
}
