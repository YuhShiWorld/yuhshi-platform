import { contacts, siteFolder } from '@yuhshi/registers';
import type { Hours } from '@yuhshi/registers/company-pages';
import { publicFetch } from './addresses';

/** Open roles and newsroom stories as YuhShi's server gives them: only approved words, only at their time (registers/company-pages.v1.json). */
type Both = { slug: string; title: string; summary: string; shownAt: string; changedAt: string | null };
export type Role = Both & { team: string; place: string; remote: boolean; countries: string[]; hours: Hours; pay: string; closes: string | null; closed: boolean };
export type Story = Both & { post: string | null };
export const WORD = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const roleList = () => publicFetch<{ items: Role[] }>('/v1/public/careers');
export const storyList = () => publicFetch<{ items: Story[] }>('/v1/public/newsroom');
export const roleOne = (slug: string) => publicFetch<{ item: Role & { words: string } }>(`/v1/public/careers/${encodeURIComponent(slug)}`);
export const storyOne = (slug: string) => publicFetch<{ item: Story & { words: string } }>(`/v1/public/newsroom/${encodeURIComponent(slug)}`);
export const rolePath = (slug: string, lang: string) => `${siteFolder(lang)}/careers/${slug}`;
export const storyPath = (slug: string, lang: string) => `${siteFolder(lang)}/newsroom/${slug}`;

/** An address people may write to, or null while its mailbox isn't in use (contacts.v1.json, L14). */
export function mailbox(id: string): string | null {
  const c = contacts.contacts.find((x) => x.id === id);
  return c && c.kind === 'mailbox' && c.status === 'in-use' ? c.address : null;
}
