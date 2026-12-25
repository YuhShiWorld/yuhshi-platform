import type { Metadata } from 'next';
import { ecosystemNames, liveRules, planNames } from '@yuhshi/contracts';
import { words } from '@yuhshi/i18n';
import { contacts } from '@yuhshi/registers';
import { seatPriceCents, seatRange, type OrgTier } from '@yuhshi/registers/business';
import { PriceCard, PricePage, type PriceProps } from '../../../../components/PricePage';
import styles from '../../../../components/pricing.module.css';
import { metadataFor } from '../../../../lib/seo';

export const dynamic = 'force-dynamic';
export const generateMetadata = async ({ params }: PriceProps): Promise<Metadata> => metadataFor('yuhorg', (await params).lang);

/** yuhshi.com/pricing/business: YuhOrg, a seat for each person. */
export default function Business(props: PriceProps) {
  const enterprise = contacts.contacts.find((c) => c.id === 'enterprise')!.address;
  return (
    <PricePage {...props} pageId="yuhorg" title="YuhOrg" lead="For people who work together. The business pays for the seats, and everyone keeps their own account.">
      {(p, lang) => {
        const w = words(lang);
        const card = (tier: OrgTier) => {
          const { min, max } = seatRange(tier);
          const each = (x: string) => `${x} for each person`;
          return (
            <PriceCard
              name={planNames.org[tier]}
              prices={[each(w.t('plans.aMonth', { price: p.say(seatPriceCents(tier, 'monthly', p.band)) })), each(w.t('plans.aYear', { price: p.say(seatPriceCents(tier, 'yearly', p.band)) }))]}
              points={[
                tier === 'team' ? w.t('biz.f.teamSize', { min: w.number(min), max: w.number(max) }) : w.t('biz.f.anySize'),
                w.t('biz.f.max', { plan: planNames.pass.max }),
                w.t('biz.f.pub', { hours: w.number(liveRules.orgHoursPerSeat) }),
                ...(tier === 'business' ? [w.t('biz.f.trends', { name: ecosystemNames.insights.trends })] : []),
              ]}
            />
          );
        };
        return (
          <>
            <ul className={styles.cards}>
              {card('team')}
              {card('business')}
              <PriceCard name={planNames.org.enterprise} prices={['Agreed with you']} points={['For large organisations', 'Terms and support that fit yours']}>
                <a href={`mailto:${enterprise}`}>Write to us</a>
              </PriceCard>
            </ul>
            <h2>What a business sees</h2>
            <p>Who has a seat, and nothing else about them. Messages, calls, orders and payments stay with each person. Everyone says yes before they are added, and can leave at any time.</p>
          </>
        );
      }}
    </PricePage>
  );
}
