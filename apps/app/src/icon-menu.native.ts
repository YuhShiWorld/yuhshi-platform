/** The menu that opens when YuhShi's icon is held on an iPhone or an Android phone (point 119). */
import { addListener, initial, setItems } from 'expo-quick-actions';
import { Platform } from 'react-native';

export type IconAct = 'quiet' | 'back';
export const ICON_MENU = true;
const ICONS: Record<IconAct, string> = Platform.OS === 'ios' ? { quiet: 'symbol:bell.slash', back: 'symbol:bell' } : { quiet: 'yuhshi_menu', back: 'yuhshi_menu' };
const isAct = (id: unknown): id is IconAct => id === 'quiet' || id === 'back';
/** What opened YuhShi stays readable while it runs: it is done once. */
let opened = isAct(initial?.id) ? initial.id : null;

export function setIconMenu(items: { id: IconAct; title: string }[]): void {
  void setItems(items.map((i) => ({ ...i, icon: ICONS[i.id] }))).catch(() => undefined);
}
export function onIconMenu(act: (id: IconAct) => void): () => void {
  const first = opened;
  opened = null;
  if (first) act(first);
  const s = addListener((a) => void (isAct(a.id) && act(a.id)));
  return () => s.remove();
}
