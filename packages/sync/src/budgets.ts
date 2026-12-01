import { storageItem } from '@yuhshi/registers';

export type StorageName = 'yuhshi.db:outbox' | 'yuhshi.db:drafts' | 'yuhshi.db:data' | 'yuh_media';

/** Size budgets come only from the storage register (L15); Lite gets the lighter budget (L9). */
export function budgetFor(name: StorageName, lite: boolean): number {
  const item = storageItem(name) as { sizeBudget?: number; sizeBudgetLite?: number } | undefined;
  const bytes = lite ? item?.sizeBudgetLite : item?.sizeBudget;
  if (!bytes) throw new Error(`No size budget in the storage register for ${name}`);
  return bytes;
}

/** How long drafts and media are kept on the device, from the storage register's "keeps for". */
export const DRAFT_DAYS = 30;
export const MEDIA_DAYS = 90;
export const DAY_MS = 24 * 60 * 60 * 1000;
