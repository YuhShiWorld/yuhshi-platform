/** Features staff can switch on and off, everywhere or in one place (registers/switches.v1.json). */
import register from '../../../registers/switches.v1.json';

export type SwitchedFeature = { id: string; name: string; what: string; places: boolean; on: boolean };
export const switches = register as { role: string; features: SwitchedFeature[] };
/** Where a switch that counts for every place is kept. */
export const EVERYWHERE = '*';
export const switchedFeature = (id: unknown): SwitchedFeature | null => switches.features.find((f) => f.id === id) ?? null;

/** Whether a feature is on in a place: off everywhere wins; a place's own switch comes next; then the register's start. */
export function isOn(feature: SwitchedFeature, set: ReadonlyMap<string, boolean>, place: string | null): boolean {
  if (set.get(EVERYWHERE) === false) return false;
  return (place ? set.get(place) : undefined) ?? feature.on;
}
