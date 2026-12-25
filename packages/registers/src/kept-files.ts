import { planAllowances } from '@yuhshi/contracts';
import register from '../../../registers/kept-files.v1.json';

/** What YuhShi keeps for someone and how much of it there can be (registers/kept-files.v1.json; YuhAddon Storage). */
export const keptFiles = register;
export type KeptKind = 'videos' | 'market' | 'recordings';

/** What a plan includes, in gigabytes. A seat in a business has what Max has. */
export const planStorageGb = (plan: string): number => (plan === 'team' || plan === 'business' ? planAllowances.max.storageGb : (planAllowances[plan as keyof typeof planAllowances] ?? planAllowances.free).storageGb);

/** "storage:200": 200 GB more for a month. Null for a size that isn't sold. */
export function storageItem(id: string): number | null {
  const gb = Number(/^storage:(\d+)$/.exec(id)?.[1] ?? NaN);
  return (register.addon.sizesGb as number[]).includes(gb) ? gb : null;
}
export const storageItemId = (gb: number): string => `storage:${gb}`;
