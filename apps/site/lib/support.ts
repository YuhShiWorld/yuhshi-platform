import type { Metadata } from 'next';
import { company, ORIGIN } from '@yuhshi/registers';
import { API_ORIGIN, publicFetch } from './addresses';

/** YuhSupport and the Help centre as the public API gives them (registers/support.v1.json; build session M1). */
export type Help = { services: { id: string; name: string; areas: { id: string; name: string }[] }[]; groups: { id: string; title: string; answers: { id: string; question: string; answer: string; screen: string | null }[] }[] };
export type OpenCase = { number: string; topic: string; state: 'open' | 'answered' | 'closed'; urgent: boolean; here: boolean; status?: string | null; lines?: { at: string; words: string }[]; messages: { mine: boolean; by?: string | null; words: string; at: string; read: boolean }[] };
export const NOT_NOW = 'YuhShi can’t be reached right now. Try again in a moment.';

export const helpNow = (lang: string) => publicFetch<Help>(`/v1/public/help?lang=${encodeURIComponent(lang)}`);

/** Sent in the body, so the private key never stands in the API's own address log. */
export async function supportPost<T>(path: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; message: string; missing: boolean }> {
  if (!API_ORIGIN) return { ok: false, message: NOT_NOW, missing: false };
  const r = await fetch(`${API_ORIGIN}/v1/public/support${path}`, { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json', 'yuhshi-request': '1' }, body: JSON.stringify(body) }).catch(() => null);
  if (!r) return { ok: false, message: NOT_NOW, missing: false };
  const j = (await r.json().catch(() => null)) as (T & { message?: string }) | null;
  return r.ok && j ? { ok: true, data: j } : { ok: false, message: j?.message ?? 'Something went wrong on our side. Try again.', missing: r.status === 404 };
}

/** The page behind a private link: never listed, and its address is never passed on to another site. */
export const privateCasePage = (): Metadata => ({ metadataBase: new URL(ORIGIN), title: `Your messages · YuhSupport · ${company.name}`, robots: { index: false, follow: false }, referrer: 'no-referrer' });
