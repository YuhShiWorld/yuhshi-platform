import type { Metadata } from 'next';
import { planNames, planPrices } from '@yuhshi/contracts';
import { words } from '@yuhshi/i18n';
import { events as E } from '@yuhshi/registers/events';
import { giftPass as R } from '@yuhshi/registers/gift-pass';
import { certificates as C } from '@yuhshi/registers/certificates';
import { GIGABYTES } from '@yuhshi/registers/plan-points';
import { listPriceCents } from '@yuhshi/registers/billing';
import { PriceCard, PricePage, type PriceProps } from '../../../../components/PricePage';
import styles from '../../../../components/pricing.module.css';
import { metadataFor } from '../../../../lib/seo';

export const dynamic = 'force-dynamic';
export const generateMetadata = async ({ params }: PriceProps): Promise<Metadata> => metadataFor('yuhaddon', (await params).lang);

/** yuhshi.com/pricing/extras: the YuhAddons that can be bought today. */
export default function Extras(props: PriceProps) {
  const a = planPrices.addon;
  return (
    <PricePage {...props} pageId="yuhaddon" title="YuhAddon" lead="Extras you buy one at a time, only when you need them. Nothing renews unless you switch it on.">
      {(p, lang) => {
        const w = words(lang);
        const once = (cents: number) => w.t('plans.once', { price: p.say(listPriceCents(cents, p.band)) });
        return (
          <ul className={styles.cards}>
            <PriceCard name={planNames.addon.liveHours} prices={[once(a.liveHours.price)]} points={[`${w.number(a.liveHours.hours)} more hours of YuhPub`, 'Yours until you have used them', 'For YuhPass Plus and above']} />
            <PriceCard name={planNames.addon.courseCertificate} prices={[`${once(a.courseCertificate)} for a YuhCourse`, `${once(a.languageCertificate)} for a language`]} points={['For a whole YuhCourse you finished', `Or for ${w.number(C.milestones.hours[0]!)} hours or more of YuhLessons that teach one language`, 'A page anyone you choose can check, and a PDF', 'It isn’t a qualification']} />
            <PriceCard name={planNames.addon.eventExtras} prices={[once(a.eventExtras)]} points={['For one YuhEvent you host', `Room for ${w.number(E.capacity.withEventExtras)} people instead of ${w.number(E.capacity.free)}`, 'A recording of the event']} />
            <PriceCard name={planNames.addon.storage} prices={[w.t('plans.aMonth', { price: p.say(listPriceCents(a.storage.monthly, p.band)) })]} points={[`${w.number(a.storage.gb, GIGABYTES)} more for your videos and files`, 'Several at once if you need them', 'Renews only if you switch that on', 'When it ends, nothing is deleted']} />
            <PriceCard name={planNames.addon.giftPass} prices={['The price of the plan where they live']} points={['YuhPass Plus, Pro or Max for someone who keeps up with you too', 'For a month or a year, and it never renews', `Not used within ${w.number(R.openDays)} days? You get all of your money back`]} />
          </ul>
        );
      }}
    </PricePage>
  );
}
