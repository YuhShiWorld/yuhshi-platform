/** YuhDev in the app (registers/yuhdev.v1.json): what the server sends. A key is in the answer that makes it, and nowhere after. */
import type { Words } from '@yuhshi/i18n';
import type { DevReason, DevTier } from '@yuhshi/registers/yuhdev';

export type DevKey = { id: string; name: string; test: boolean; last4: string; usedOn: string | null; madeAt: string };
type Both = { calls: number; chars: number };
export type DevAccount = {
  id: string; /** The business's name; null for someone's own. */ name: string | null; role: 'owner' | 'admin'; what: string; tier: DevTier; proUntil: string | null;
  used: Both; included: Both; /** Of steps already paid for. */ left: Both; days: Array<{ day: string } & Both>; keys: DevKey[]; off: { reason: DevReason; note: string | null } | null;
  prices: { callsStepMilli: number; charsStepMilli: number; proCents: number }; /** Only for whoever pays. */ money: { leftCents: number; backCents: number } | null;
};
export type Developers = { ageChecked: boolean; accounts: DevAccount[]; /** The person's businesses without one. */ businesses: { id: string; name: string }[]; own: boolean };
export const devProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('dev.offline') : (r.message ?? w.t('common.somethingWrong')));
