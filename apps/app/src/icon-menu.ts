/** The menu that opens on YuhShi's icon. In browsers it stands in the web manifest, so there is nothing to set here. */
export type IconAct = 'quiet' | 'back';
export const ICON_MENU = false;
export function setIconMenu(_items: { id: IconAct; title: string }[]): void {}
export function onIconMenu(_act: (id: IconAct) => void): () => void {
  return () => undefined;
}
