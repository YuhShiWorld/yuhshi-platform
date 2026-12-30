/** The server modules and timed jobs of build session M5 (plans, money and the Console). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import { billingModule, sweepOrders, sweepPlans, sweepReceipts, sweepRenewing } from '../modules/billing';
import { cartModule, sweepCarts } from '../modules/cart';
import { payNoticesModule } from '../modules/pay-notices';
import { payingModule } from '../modules/paying';
import { gettingPaidModule } from '../modules/getting-paid';
import { payoutDeskModule } from '../modules/payout-desk';
import { giftShopModule } from '../modules/gift-shop';
import { payDeskModule } from '../modules/pay-desk';
import { plansModule } from '../modules/plans';
import { switchesModule } from '../modules/switches';
import { sweepClaims } from '../bank-claims';
import { bankDeskModule } from '../modules/bank-desk';
import { sweepPayouts } from '../payouts';
import { releaseGifts } from '../gift-shop';
import { sweepTickets } from '../event-tickets';
import { sweepRecordings } from '../event-recordings';
import { refreshRates } from '../rates';
import { endOrgPlans } from '../orgs';
import { orgsModule } from '../modules/orgs';
import { adsModule } from '../modules/ads';
import { adsBringModule } from '../modules/ads-bring';
import { adsRunningModule } from '../modules/ads-running';
import { adsResultsModule } from '../modules/ads-results';
import { sweepAds } from '../ads';
import { campaignsModule } from '../modules/campaigns';
import { sweepCampaigns } from '../campaigns';
import { insightsModule } from '../modules/insights';
import { surveysModule } from '../modules/surveys';
import { talentModule } from '../modules/talent';
import { sweepInsights } from '../insights';
import { sweepSurveys } from '../surveys';
import { sweepPortfolioPictures } from '../portfolios';
import { sweepSurveyPictures } from '../survey-pictures';
import { sweepTalent } from '../talent';
import { yuhpartnersModule } from '../modules/yuhpartners';
import { sweepShares } from '../partner-shares';
import { yuhdevModule } from '../modules/yuhdev';
import { sweepDev } from '../yuhdev';
import { sweepTutoring, tutoringModule } from '../modules/tutoring';
import { portfoliosModule } from '../modules/portfolios';
import { shopsModule } from '../modules/shops';
import { companyPagesModule } from '../modules/company-pages';
import { extrasModule } from '../modules/extras';
import { sweepGiftPasses } from '../gift-pass';
import { controlModule } from '../modules/control';
import { sweepControl } from '../control';
import { flushMeter } from '../meter';
import { giftCirclesModule } from '../modules/gift-circles';
import { certificatesModule } from '../modules/certificates';
import { sweepCircles } from '../gift-circles';
import { sweepOutside } from '../pub-outside';
import { pubOutsideModule } from '../modules/pub-outside';
import { receiptLinksModule, sweepReceiptLinks } from '../modules/receipt-links';
import { goodbyeModule } from '../modules/goodbye';
import { picturesDeskModule } from '../modules/pictures-desk';
import { sweepPrints } from '../picture-prints';
import { sweepRoomReactions } from '../room-reactions';
import type { Lane } from './index';

export const m5: Lane = {
  modules: [billingModule, plansModule, cartModule, switchesModule, payNoticesModule, payDeskModule, bankDeskModule, payingModule, gettingPaidModule, payoutDeskModule, giftShopModule, orgsModule, adsBringModule, adsRunningModule, adsResultsModule, adsModule, campaignsModule, insightsModule, surveysModule, talentModule, shopsModule, portfoliosModule, tutoringModule, yuhpartnersModule, yuhdevModule, companyPagesModule, extrasModule, controlModule, giftCirclesModule, certificatesModule, pubOutsideModule, picturesDeskModule, goodbyeModule, receiptLinksModule],
  jobs: [
    // Reactions in rooms: gone a few seconds after they were shown.
    { name: 'room-reactions', every: 5 * 60_000, run: sweepRoomReactions },
    // Also live on: how each place is doing, and nothing left running after a YuhPub.
    { name: 'pub-outside', every: 60_000, run: sweepOutside },
    // Addresses of shown receipts that have ended.
    { name: 'receipt-links', every: 60 * 60_000, run: sweepReceiptLinks },
    // Fingerprints of pictures that have gone.
    { name: 'picture-prints', every: 60 * 60_000, run: sweepPrints },
    // The staff page's totals: what was counted since the last minute, and once an hour which countries are over budget.
    { name: 'meter', every: 60_000, run: flushMeter },
    { name: 'control', every: 60 * 60_000, run: sweepControl },
    // YuhDev: money that was used is booked as used.
    { name: 'yuhdev', every: 60 * 60_000, run: sweepDev },
    // YuhPartners: a month's shares, once each payment is old enough; nothing to do on most hours.
    { name: 'partner-shares', every: 60 * 60_000, run: sweepShares },
    // Exchange rates, asked of the payment partners twice a day; looked at every hour so a missed one is caught up.
    { name: 'pay-rates', every: 60 * 60_000, run: refreshRates },
    // Payments finished after the app was closed, asked of the partner every minute.
    { name: 'pay-orders', every: 60_000, run: sweepOrders },
    // What renews by itself: told before, charged on its day, before the plans that end are looked at.
    { name: 'pay-renewals', every: 60 * 60_000, run: sweepRenewing },
    // Receipts by email, one for each payment.
    { name: 'pay-receipts', every: 5 * 60_000, run: sweepReceipts },
    // Money on its way to people: sent, and asked about until the partner says it arrived.
    { name: 'pay-payouts', every: 60_000, run: sweepPayouts },
    // Payments a buyer's bank asked back: how they stand, and any whose notice never came.
    { name: 'pay-claims', every: 60 * 60_000, run: sweepClaims },
    // YuhGifts paid with money reach their receivers when the safety hold is over.
    { name: 'pay-gifts', every: 60 * 60_000, run: releaseGifts },
    // Gift Circles: full ones go, the ones whose time is over give everything back.
    { name: 'gift-circles', every: 5 * 60_000, run: sweepCircles },
    // Gift Passes nobody used in time: the money goes back.
    { name: 'gift-passes', every: 60 * 60_000, run: sweepGiftPasses },
    // Tickets of events that happened, and the money back for those that didn't.
    { name: 'pay-tickets', every: 60_000, run: sweepTickets },
    // Tutoring: reminders, lessons that happened, and the money back for those that didn't.
    { name: 'tutoring', every: 60_000, run: sweepTutoring },
    // Event recordings: fetched, checked, and removed after their days.
    { name: 'event-recordings', every: 60_000, run: sweepRecordings },
    // Paid plan periods that are over.
    { name: 'pay-plans', every: 60 * 60_000, run: sweepPlans },
    // YuhOrg plans that are over: everyone goes back to their own plan.
    { name: 'org-plans', every: 60 * 60_000, run: (ctx) => endOrgPlans(ctx.db, ctx.now()) },
    // YuhAds: what was used is booked, waiting ads are checked, pages looked at again, old counts removed.
    { name: 'ads', every: 5 * 60_000, run: sweepAds },
    // YuhCampaign: videos that went public, days that passed, work that ended, briefs whose time is over.
    { name: 'campaigns', every: 5 * 60_000, run: sweepCampaigns },
    // YuhSurvey: answers paid after their days, surveys that are full or over, money back for empty places.
    { name: 'surveys', every: 5 * 60_000, run: sweepSurveys },
    // Pictures of a user test that are still waiting for their check.
    { name: 'portfolio-pictures', every: 5 * 60_000, run: sweepPortfolioPictures },
    { name: 'survey-pictures', every: 5 * 60_000, run: sweepSurveyPictures },
    // Finding talent: projects whose days are over, and answers kept long enough.
    { name: 'talent', every: 10 * 60_000, run: sweepTalent },
    // YuhInsights: today's trends; visits older than what is shown go.
    { name: 'insights', every: 60 * 60_000, run: sweepInsights },
    // YuhCarts nobody changed for 90 days, cleared without a notice.
    { name: 'pay-carts', every: 60 * 60_000, run: sweepCarts },
  ],
};
