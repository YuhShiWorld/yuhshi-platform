import type { Metadata } from 'next';
import { creatorShares, planPrices } from '@yuhshi/contracts';
import { points as POINTS } from '@yuhshi/registers/points';
import { listPriceCents, planPriceCents } from '@yuhshi/registers/billing';
import { seatPriceCents } from '@yuhshi/registers/business';
import { PriceCard, PricePage, type PriceProps } from '../../../components/PricePage';
import styles from '../../../components/pricing.module.css';
import { metadataFor } from '../../../lib/seo';

export const dynamic = 'force-dynamic';
export const generateMetadata = async ({ params }: PriceProps): Promise<Metadata> => metadataFor('compare-plans', (await params).lang);

/** yuhshi.com/pricing: what YuhShi costs, what each family of plans is for, and what people keep when they sell. */
export default function Pricing(props: PriceProps) {
  return (
    <PricePage {...props} pageId="compare-plans" title="Prices" lead="YuhShi is free to use for as long as you like. A plan adds more, and you can stop whenever you want.">
      {(p, lang) => {
        const share = (x: number) => new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 }).format(x);
        const work = Object.values(creatorShares.work);
        const gifts = Object.values(POINTS.gifts.receiverShare) as number[];
        const range = (all: number[]) => `${share(Math.min(...all))} to ${share(Math.max(...all))}`;
        const keeps: Array<[string, string]> = [
          ['YuhGifts you receive, by your plan', range(gifts)],
          ['YuhMarket files', share(creatorShares.market.digitalFiles)],
          ['YuhWork services, by your plan', range(work)],
          ['YuhCourses sold through your own link', share(creatorShares.market.learnOwnLink)],
          ['YuhCourses people find on YuhShi', share(creatorShares.market.learnThroughYuhshi)],
          ['YuhEvents tickets', share(creatorShares.eventTickets)],
          ['YuhExplore places', share(creatorShares.explore)],
          ['YuhStore apps', share(creatorShares.storeApps)],
        ];
        return (
          <>
            <ul className={styles.cards}>
              <PriceCard name="YuhPass" prices={[`Free, or from ${p.say(planPriceCents({ tier: 'plus', period: 'monthly' }, p.band))} a month`]} points={['For one person, or a family of five', 'Sharper calls, hours of YuhPub, bonus YuhPoints', 'By the month, by the year, or once for good']}>
                <a href={p.to('yuhpass')}>See YuhPass plans</a>
              </PriceCard>
              <PriceCard name="YuhOrg" prices={[`From ${p.say(seatPriceCents('team', 'monthly', p.band))} a month for each person`]} points={['For teams, schools, companies and organisations', 'A seat for each person, one payment for all', 'Everyone keeps their own account']}>
                <a href={p.to('yuhorg')}>See YuhOrg plans</a>
              </PriceCard>
              <PriceCard name="YuhAddon" prices={[`From ${p.say(listPriceCents(Math.min(planPrices.addon.liveHours.price, planPrices.addon.eventExtras, planPrices.addon.storage.monthly), p.band))}`]} points={['Extras for when you need a little more', 'Bought one at a time', 'Nothing renews unless you switch it on']}>
                <a href={p.to('yuhaddon')}>See the extras</a>
              </PriceCard>
            </ul>
            <h2>What you keep when you sell</h2>
            <p>This is your part of the price. What the payment partner charges is shown separately, and it never comes out of your part.</p>
            <dl className={styles.shares}>
              {keeps.map(([what, part]) => <div key={what} style={{ display: 'contents' }}><dt>{what}</dt><dd>{part}</dd></div>)}
            </dl>
          </>
        );
      }}
    </PricePage>
  );
}
