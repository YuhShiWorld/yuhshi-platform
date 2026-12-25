import type { Metadata } from 'next';
import { planAllowances, planNames, planPrices } from '@yuhshi/contracts';
import { words } from '@yuhshi/i18n';
import { billing as B, planPriceCents } from '@yuhshi/registers/billing';
import { GIGABYTES, planPoints, type PaidTier } from '@yuhshi/registers/plan-points';
import { points as POINTS } from '@yuhshi/registers/points';
import { PriceCard, PricePage, type PriceProps } from '../../../../components/PricePage';
import styles from '../../../../components/pricing.module.css';
import { yearSaves } from '../../../../lib/pricing';
import { metadataFor } from '../../../../lib/seo';

export const dynamic = 'force-dynamic';
export const generateMetadata = async ({ params }: PriceProps): Promise<Metadata> => metadataFor('yuhpass', (await params).lang);

/** yuhshi.com/pricing/personal: every YuhPass, with the same words the app uses for what each one adds. */
export default function Personal(props: PriceProps) {
  return (
    <PricePage {...props} pageId="yuhpass" title="YuhPass" lead="Plans for one person or a family. Start free, and move up only if you want what a plan adds.">
      {(p, lang) => {
        const w = words(lang);
        const cents = (tier: PaidTier, period: 'monthly' | 'yearly' | 'once') => planPriceCents({ tier, period }, p.band);
        const saves = w.number(yearSaves(cents('plus', 'monthly'), cents('plus', 'yearly')), { style: 'percent' });
        return (
          <>
            <ul className={styles.cards}>
              <PriceCard name={planNames.pass.free} prices={['Free, for as long as you like']} points={['Exchanges, videos, chat and calls', 'YuhLessons to watch', `${w.number(planAllowances.free.storageGb, GIGABYTES)} of storage for your videos and files`, `Keep ${w.number(POINTS.gifts.receiverShare.free, { style: 'percent' })} of every YuhGift you receive, as YuhPoints to spend`, 'Ads, never chosen by anything about you']} />
              {(['plus', 'pro', 'max', 'fam'] as const).map((tier) => (
                <PriceCard key={tier} name={planNames.pass[tier]} prices={[w.t('plans.aMonth', { price: p.say(cents(tier, 'monthly')) }), w.t('plans.aYear', { price: p.say(cents(tier, 'yearly')) })]} points={planPoints(w, tier, p.hours(tier), B.plans.family.seats)} />
              ))}
              <PriceCard name={planNames.pass.life} prices={[w.t('plans.once', { price: p.say(cents('life', 'once')) })]} note={`${p.say(planPriceCents({ tier: 'life', period: 'once' }, p.band, true))} for the first ${w.number(planPrices.pass.life.foundersLimit)} members`} points={planPoints(w, 'life', p.hours('life'), B.plans.family.seats)} />
            </ul>
            <p className="note">{`${w.t('plans.yearlySaves', { percent: saves })} An hour of YuhPub is for up to 20 people watching at the same time; with more watching, hours go faster.`}</p>
          </>
        );
      }}
    </PricePage>
  );
}
