import register from '../../../registers/all-places.v1.json';

/** All of YuhShi (owner, 2026-12-23; registers/all-places.v1.json): the places people go to, in their designed groups. */
export type Place = { screen: string; art: string };
export type PlaceGroup = { id: string; places: Place[] };
export const places = register;

/** The groups with only the places whose screen exists here; a group with none is left out. */
export function placeGroups(exists: (screen: string) => boolean): PlaceGroup[] {
  return register.groups.map((g) => ({ id: g.id, places: g.places.filter((p) => exists(p.screen)) })).filter((g) => g.places.length > 0);
}
