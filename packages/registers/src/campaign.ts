import { ecosystemPrices } from '@yuhshi/contracts';
import register from '../../../registers/campaign.v1.json';
import { wordProblems } from './ads';
import { workKept } from './work';

/** YuhCampaign (registers/campaign.v1.json): what a brief may say, what the business pays and what the creator receives. */
export const campaign = register;
export type CampaignPost = 'glints' | 'yarns' | 'sagas';
export const campaignCategories = register.categories.map((c) => c.id);
export const isCampaignCategory = (id: unknown): id is string => typeof id === 'string' && campaignCategories.includes(id);
export const isCampaignPost = (id: unknown): id is CampaignPost => typeof id === 'string' && register.post.kinds.includes(id);

/** YuhShi's fee for the business, rounded up to a whole cent, on top of what the creator is paid. */
export const campaignFee = (payCents: number): number => Math.ceil((payCents * ecosystemPrices.campaign.brandFeePercent) / 100);
export const campaignCost = (payCents: number): number => payCents + campaignFee(payCents);
/** What the creator receives: their YuhWork part, by YuhPass. */
export const campaignKept = (payCents: number, plan: string): number => workKept(payCents, plan);
export const daySponsorFrom = ecosystemPrices.campaign.daySponsorshipFrom;

const LIKES = /\b(likes?|follow(?:ers?)?|subscribers?|views?|5 stars?|five stars?|positive reviews?)\b[^.\n]{0,40}\b(paid|pay|get|each|per|bonus|guarantee)|\b(buy|pay for|paid for|per)\b[^.\n]{0,20}\b(likes?|followers?|subscribers?|views?|reviews?)\b/i;
/** Words in a brief that a person at YuhShi should look at with care. They never decide by themselves. */
export function briefFlags(text: string): Array<'scams' | 'notAllowed' | 'likes'> {
  const p = wordProblems(text);
  return [p.scams ? ('scams' as const) : null, p.notAllowed ? ('notAllowed' as const) : null, LIKES.test(text) ? ('likes' as const) : null].filter((x) => x !== null);
}
