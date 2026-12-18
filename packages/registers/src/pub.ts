import pubRegister from '../../../registers/pub.v1.json';

/** YuhPub, Public Live (registers/pub.v1.json): who may go live, how minutes count, audiences, guests and chat. */
export const pub = pubRegister;
export type PubAudience = (typeof pubRegister.audiences)[number];

/** Minutes used by one minute live with `watching` people: one for every 20 watching, rounded up, at least one. */
export function minutesUsed(watching: number, perHour = 20): number {
  return Math.max(1, Math.ceil(Math.max(0, watching) / perHour));
}

/** Whether a member's plan can go live with YuhPub. */
export const planCanGoLive = (plan: string | null | undefined) => (pub.plans as readonly string[]).includes(plan ?? 'free');
