/**
 * Keep up with more than people (Keep up settings, section 1; build session M1): what each is called, its icon, and the
 * way to it. Opening one is done by the shell, which knows every screen.
 */
import type { WordKey, Words } from '@yuhshi/i18n';
import type { KeepUpSetting } from '@yuhshi/registers/keepup';
import type { ThingTarget } from '@yuhshi/registers/push';
import type { IconName } from '@yuhshi/ui';
import { breakable } from './text-breaks';

export type Thing = { target: ThingTarget; id: string; name: string | null; interest?: string; /** A shop's newest item. */ item?: string; setting?: KeepUpSetting | null };
export const THING_ICONS: Record<ThingTarget, IconName> = { kin: 'similar', space: 'friends', course: 'learn', shop: 'market', topic: 'idea', place: 'map', 'blog-topic': 'yuhshi' };
/** Its name in the reader's own language where it has one: a YuhKin's interest, a place. */
export const thingName = (w: Words, t: Pick<Thing, 'target' | 'id' | 'name' | 'interest'>): string => (t.interest ? w.t(`interest.${t.interest}` as WordKey) : t.target === 'place' ? w.country(t.id) : t.name === null ? w.t('video.someone') : t.target === 'shop' ? breakable(t.name) : t.name);

let go: ((t: Pick<Thing, 'target' | 'id' | 'item'>) => void) | null = null;
export const openThing = (t: Pick<Thing, 'target' | 'id' | 'item'>) => go?.(t);
export function onOpenThing(open: typeof go & object): () => void {
  go = open;
  return () => {
    if (go === open) go = null;
  };
}
