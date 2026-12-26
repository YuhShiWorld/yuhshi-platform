/** What's this? (registers/screen-help.v1.json): the screen whose words say what a screen is for. */
import navigation from '../../../registers/navigation.v1.json';
import register from '../../../registers/screen-help.v1.json';

export const screenHelp = register;
const parents = new Map((navigation.screens as Array<{ id: string; parent?: string | null }>).map((s) => [s.id, s.parent ?? null]));
/** The screen itself when it has its own words, else the nearest one above it. */
export function helpOf(id: string): string | null {
  for (let at: string | null = id, n = 0; at && n < 12; at = parents.get(at) ?? null, n++) if (register.screens.includes(at)) return at;
  return null;
}
