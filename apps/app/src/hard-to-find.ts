/**
 * "Hard to find something?" (menu-order, LOCKED, improvement 22): from an empty search in any long menu or in Search,
 * it opens YuhFeedback with the kind "Hard to find" and what was searched already written, so staff learn which words
 * people use. The shell listens; menus anywhere call `askHardToFind`.
 */
export type HardToFind = (where: string, query: string) => void;
let handler: HardToFind | null = null;
export function onHardToFind(h: HardToFind | null) {
  handler = h;
}
export function askHardToFind(where: string, query: string) {
  handler?.(where, query);
}
