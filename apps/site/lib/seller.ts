import { publicFetch, type PublicItem } from './addresses';
import { eventList, type PublicEvent } from './events';
import type { PublicCourse } from './learn';
import type { Maker, ShopCard, ShopKind } from './shop';

/** One person's shop on yuhshi.com (registers/shops.v1.json onSite): only what they put here themselves, never a count or a price. */
export type PublicShop = { name: string; line: string | null; about: string | null; by: Maker };
export const sellerShop = (code: string) => publicFetch<PublicItem & { shop?: PublicShop }>(`/v1/public/items/shop/${code}`);
export const sellerShops = () => publicFetch<{ shops: Array<{ code: string; name: string; path: string }> }>('/v1/public/shops');

/** Each service's own public list, asked for this shop. Null where it can't be reached. */
export async function sellerThings(code: string) {
  const list = async (k: ShopKind): Promise<ShopCard[] | null> => (await publicFetch<{ items: ShopCard[] }>(`/v1/public/shop/${k}?shop=${code}`))?.data?.items ?? null;
  const [market, app, work, courses, events] = await Promise.all([
    list('market'),
    list('app'),
    list('work'),
    publicFetch<{ courses: PublicCourse[] }>(`/v1/public/learn/courses?shop=${code}`).then((r) => r?.data?.courses ?? null),
    eventList({ shop: code }).then((r): PublicEvent[] | null => r?.data?.events ?? null),
  ]);
  return { market, app, work, courses, events };
}
