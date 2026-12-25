/** Shops in the app (registers/shops.v1.json): whose is open, and what the server says about it. */
import { addressNow } from './address-now';
import { isId } from '@yuhshi/contracts';
import { isCode } from '@yuhshi/registers/links';
import type { ShopDraft, ShopReason } from '@yuhshi/registers/shops';
import type { MarketSeller } from './market';
import type { Navigate } from './screens/Shell';

export type ShopView = { userId: string; /** The one its words' translation is kept by. */ wordsId: string | null; name: string | null; line: string | null; about: string | null; by: MarketSeller; mine: boolean; link: string | null };
export type MyShop = { ageChecked: boolean; shop: { words: ShopDraft; state: 'waiting' | 'listed' | 'declined'; reason: ShopReason | null; shown: boolean; onSite: boolean; link: string | null } | null };

let whose: string | null = null;
/** The one opened here, or the one in the web address (Open in YuhShi on yuhshi.com says its code). */
export function chosenShop(): string | null {
  if (whose) return whose;
  const at = addressNow();
  if (at?.pathname !== '/market/shop') return null;
  const id = new URLSearchParams(at.search).get('id');
  return id && (isId(id, 'user') || isCode(id)) ? id : null;
}
/** The shop on the screen now: an item opened over it doesn't offer the way to where you already are. */
let onScreen: string | null = null;
export const shopOnScreen = () => onScreen;
export const showShop = (userId: string | null): void => void (onScreen = userId);
export function openShop(nav: Navigate, userId: string): void {
  whose = userId;
  nav.open('discover.shop');
}
