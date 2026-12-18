import register from '../../../registers/link-previews.v1.json';

/**
 * Link previews (owner, 2026-12-18; registers/link-previews.v1.json): a pasted web address in any writing bar gets
 * Facebook's preview card, made by YuhShi's server. Shared by the app (which address gets a card) and the server.
 */
export const linkPreviews = register;

/** A web address in words: with http(s)://, www. or a bare domain followed by a path. Kept in step with @yuhshi/scan. */
const LINK = /\b(?:https?:\/\/[^\s<>"]+|www\.[^\s<>"]+|(?:[a-z0-9-]+\.)+[a-z]{2,24}\/[^\s<>"]*)/giu;

/** Every web address in the words, as written (trailing full stops, commas and brackets left out). */
export function linksIn(words: string | null | undefined): string[] {
  if (!words) return [];
  return [...words.matchAll(LINK)].map((m) => m[0].replace(/[).,!?;:'"’”]+$/u, '')).filter((l) => l.length <= register.maxUrlLength);
}

/** The address a card is made for: the first in the words, as a full https:// (or http://) address. */
export function previewUrl(words: string | null | undefined): string | null {
  const first = linksIn(words)[0];
  if (!first) return null;
  return /^https?:\/\//i.test(first) ? first : `https://${first}`;
}

/** The host of an address, lower case and without www. */
export function hostOf(url: string): string {
  return url.replace(/^https?:\/\//i, '').split(/[/?#:]/)[0]!.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
}

/** What the server answers for an address: the card's words and picture, or nothing to show. */
export type LinkPreview = { url: string; host: string; site: string; title: string | null; description: string | null; image: { id: string; width: number; height: number } | null };

/** Whether the card is Facebook's wide one (picture across the top) or the compact row (small picture at the start). */
export function previewShape(p: Pick<LinkPreview, 'image'>): 'wide' | 'compact' | 'words' {
  if (!p.image) return 'words';
  return p.image.width >= register.card.wideFromWidth && p.image.width / p.image.height >= register.card.wideFromAspect ? 'wide' : 'compact';
}
