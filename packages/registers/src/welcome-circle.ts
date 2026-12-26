/** Welcome Circle (registers/welcome-circle.v1.json): who may volunteer, and whether the training was understood. */
import register from '../../../registers/welcome-circle.v1.json';

export const welcomeCircle = register;
export type WelcomeNeed = 'finished' | 'days' | 'reported';
/** What someone still needs before they can ask to join. */
export function welcomeNeeds(p: { finished: number; days: number; reportedDaysAgo: number | null }): WelcomeNeed[] {
  const n = register.volunteer.needs;
  return [...(p.finished < n.finished ? ['finished' as const] : []), ...(p.days < n.days ? ['days' as const] : []), ...(p.reportedDaysAgo !== null && p.reportedDaysAgo < n.noReportUpheldDays ? ['reported' as const] : [])];
}
/** The questions answered differently from the rules; none when all are understood. */
export const notUnderstood = (answers: Record<string, unknown>): string[] => register.questions.filter((q) => answers[q.id] !== q.ok).map((q) => q.id);
