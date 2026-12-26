import register from '../../../registers/shops.v1.json';

/** The rules of a shop (registers/shops.v1.json): one page with everything one person offers. */
export const shops = register;
export type ShopSection = 'market' | 'app' | 'work' | 'course' | 'lessons' | 'experience' | 'event';
export const SHOP_SECTIONS = register.sections as ShopSection[];
export type ShopReason = 'misleading' | 'contact' | 'not-theirs' | 'unkind' | 'unclear';
export type ShopDraft = { name: string; line: string; about: string };

/** Why these words can't be sent, or null. Contact details are refused by the server's own check. */
export function shopWordsProblem(d: ShopDraft): { field: keyof ShopDraft; why: 'short' | 'long' | 'name' } | null {
  const w = register.words;
  const n = (s: string) => [...s].length;
  if (n(d.name) < w.nameMin) return { field: 'name', why: 'short' };
  if (n(d.name) > w.nameMax) return { field: 'name', why: 'long' };
  // Nobody can call their shop YuhShi's own, however it is spelled.
  if (/yuh[^\p{L}]*sh[i1!]/iu.test(d.name.normalize('NFKC'))) return { field: 'name', why: 'name' };
  if (n(d.line) > w.lineMax) return { field: 'line', why: 'long' };
  if (n(d.about) > w.aboutMax) return { field: 'about', why: 'long' };
  return null;
}
