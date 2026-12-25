// Continue with YuhShi (registers/continue.v1.json): the scopes a company may ask for and every limit, in one place.
// Its own entry point, so only the consent screen and the server load it.
import { yuhstoreRules } from '@yuhshi/contracts';
import continueRegister from '../../../registers/continue.v1.json';

export const continueRules = continueRegister;
export type Scope = 'openid' | 'profile' | 'email' | 'adult';
export const scopeIds = continueRegister.scopes.map((s) => s.id as Scope);
/** The scopes a request names, in the register's order, or null when it names one that doesn't exist. */
export function readScopes(asked: unknown): Scope[] | null {
  const list = typeof asked === 'string' ? asked.split(/\s+/).filter(Boolean) : Array.isArray(asked) ? asked : null;
  if (!list || !list.every((x) => typeof x === 'string')) return null;
  // Anything never reachable has no name to ask by: a request naming it is refused whole.
  if (list.some((x) => !scopeIds.includes(x as Scope))) return null;
  if (!list.includes('openid')) return null;
  return scopeIds.filter((s) => list.includes(s));
}
/** What a person may switch off: everything but the sign-in ID itself. */
export const optional = (s: Scope) => s !== 'openid';
export const neverReachable = yuhstoreRules.neverReachable;
export const limits = continueRegister.limits;
