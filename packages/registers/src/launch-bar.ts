/** YuhHop's launch bar (registers/now.v1.json launchBar; owner, 2026-12-09): it opens to the public only when all four are true. */
import now from '../../../registers/now.v1.json';

const WORDS: Record<keyof typeof now.launchBar.status, string> = {
  onPhoneNudityCheck: 'the on-phone nudity check, checked on real phones',
  reportEvidence: 'Report saves evidence',
  humanReview24x7: 'people reviewing reports day and night',
  newAccountCap: 'a daily limit for new accounts',
};
/** What is still missing, in plain words. */
export const launchBarMissing = (status: Record<string, boolean> = now.launchBar.status): string[] => Object.entries(WORDS).filter(([id]) => status[id] !== true).map(([, words]) => words);
