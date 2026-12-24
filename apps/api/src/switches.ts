/** Whether a feature is switched on where someone is (registers/switches.v1.json). Asked on the server only. */
import type { Db } from '@yuhshi/db';
import { isOn, switchedFeature } from '@yuhshi/registers/switches';

export async function switchesOf(db: Db, feature: string): Promise<Map<string, boolean>> {
  return new Map((await db.query<{ place: string; is_on: boolean }>('SELECT place, is_on FROM feature_switches WHERE feature = $1', [feature])).map((r) => [r.place, r.is_on]));
}
export async function featureOn(db: Db, feature: string, place: string | null): Promise<boolean> {
  const f = switchedFeature(feature);
  if (!f) throw new Error(`"${feature}" has no switch in registers/switches.v1.json`);
  return isOn(f, await switchesOf(db, feature), place);
}
