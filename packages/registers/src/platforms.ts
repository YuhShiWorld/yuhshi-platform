// Share Out (Master Blueprint L22): the platforms a member can share their own videos to, each with the shape and
// length it takes. Its own entry point so the app's first download stays small: the share screen loads it.
import platformsRegister from '../../../registers/platforms.v1.json';

export const platforms = platformsRegister;
export type Platform = (typeof platformsRegister.platforms)[number];
export type ShapeId = keyof typeof platformsRegister.shapes;

/** The platforms for a member in this country, in the register's order. */
export function platformsFor(country: string | null): Platform[] {
  return platformsRegister.platforms.filter((p) => !country || !('notIn' in p) || !(p.notIn as string[]).includes(country));
}

export function platformById(id: string): Platform | null {
  return platformsRegister.platforms.find((p) => p.id === id) ?? null;
}

/** The output size for a shape, from the picture's own size: the short side keeps `short` pixels (never enlarged). */
export function shapeSize(shape: ShapeId, source: { width: number; height: number }, short: number): { width: number; height: number } {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const ratio = platformsRegister.shapes[shape];
  const s = Math.min(short, Math.min(source.width, source.height));
  if (!ratio) {
    const k = s / Math.min(source.width, source.height);
    return { width: even(source.width * k), height: even(source.height * k) };
  }
  return ratio.width <= ratio.height ? { width: even(s), height: even((s * ratio.height) / ratio.width) } : { width: even((s * ratio.width) / ratio.height), height: even(s) };
}

/**
 * How the picture goes into the shape: cropped from the middle when the shapes are close, otherwise kept whole over
 * a soft blurred fill. Never squashed.
 */
export function fitFor(source: { width: number; height: number }, out: { width: number; height: number }): 'crop' | 'fill' | 'same' {
  const a = source.width / source.height;
  const b = out.width / out.height;
  const change = Math.abs(a - b) / Math.max(a, b);
  if (change < 0.01) return 'same';
  return change <= platformsRegister.rules.cropWhenWithin ? 'crop' : 'fill';
}

/** Parts of equal length, each within the platform's limit; a video within the limit is one part. */
export function partsFor(seconds: number, maxSeconds: number): { start: number; end: number }[] {
  const n = Math.max(1, Math.ceil(seconds / maxSeconds - 1e-9));
  return Array.from({ length: n }, (_, i) => ({ start: (seconds * i) / n, end: (seconds * (i + 1)) / n }));
}

/**
 * Direct posting (owner, 2026-12-24): the account a destination posts through, and the place on it (feed, Reels,
 * Story, Shorts and the rest), or null where the platform has no official way and the share screen is used.
 */
export type AccountId = 'tiktok' | 'instagram' | 'facebook' | 'youtube' | 'x' | 'linkedin' | 'threads';
export const directAccounts = (Object.keys(platformsRegister.accounts) as string[]).filter((k) => k !== 'what' && k !== 'returnPath' && k !== 'stateMinutes') as AccountId[];
export function directFor(p: Platform): { account: AccountId; place: string } | null {
  const q = p as Platform & { account?: string; place?: string };
  return q.direct === 'api' && q.account && q.place ? { account: q.account as AccountId, place: q.place } : null;
}
export function accountName(a: AccountId): string {
  return (platformsRegister.accounts as unknown as Record<AccountId, { name: string }>)[a].name;
}
/** Every destination an account posts to. */
export const placesOf = (a: AccountId) => platformsRegister.platforms.filter((p) => directFor(p)?.account === a);
