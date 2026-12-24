/** Features and partners staff can switch on and off, everywhere or in one place (registers/switches.v1.json). */
import register from '../../../registers/switches.v1.json';

export type Stop = string | { route: string; unless: { field: string; is: unknown } };
/** launchBar: YuhHop's four conditions; counsel: a note saying which lawyer cleared it there. */
export type Need = 'launchBar' | 'counsel';
export type SwitchedFeature = { id: string; name: string; what: string; places: boolean; on: boolean; needs?: Need; screens: string[]; stops: Stop[]; kinds: string[] };
export const switches = register as unknown as { role: string; features: SwitchedFeature[]; partners: { rule: string; roles: string[] }; coming: { why: string; names: string[] } };
/** Where a switch that counts for every place is kept. */
export const EVERYWHERE = '*';
export const switchedFeature = (id: unknown): SwitchedFeature | null => switches.features.find((f) => f.id === id) ?? null;

/** Whether something is on in a place: off everywhere wins; a place's own switch comes next; then everywhere's; then how it starts. */
export function isOn(feature: Pick<SwitchedFeature, 'on'>, set: ReadonlyMap<string, boolean>, place: string | null): boolean {
  const all = set.get(EVERYWHERE);
  if (all === false) return false;
  return (place ? set.get(place) : undefined) ?? all ?? feature.on;
}

/** What a request to the server would start: every feature that has a word about it. `route` as the server names it. */
export function stoppedBy(method: string, route: string, body: unknown): SwitchedFeature[] {
  const at = `${method} ${route}`;
  const field = (name: string) => (body && typeof body === 'object' ? (body as Record<string, unknown>)[name] : undefined);
  return switches.features.filter((f) =>
    f.stops.some((s) => {
      if (typeof s === 'string') return s === at;
      return s.route === at && field(s.unless.field) !== s.unless.is;
    }),
  );
}
/** The feature something for sale belongs to. */
export const featureOfSale = (kind: string, id: string): SwitchedFeature | null => switches.features.find((f) => f.kinds.some((k) => (k.includes(':') ? kind === k.split(':')[0] && id.startsWith(k.split(':')[1]!) : k === kind))) ?? null;
/** The feature a screen of the app belongs to. */
export const featureOfScreen = (screen: string): SwitchedFeature | null => switches.features.find((f) => f.screens.includes(screen)) ?? null;
