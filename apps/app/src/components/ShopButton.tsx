/** The door to a person's shop from anything they offer (registers/shops.v1.json). */
import { Button } from '@yuhshi/ui';
import { useApp } from '../context';
import type { Navigate } from '../screens/Shell';
import { openShop, shopOnScreen } from '../shop';

export function ShopButton({ userId, nav, onOpen }: { userId: string; nav: Navigate; /** Closes the sheet it is in first. */ onOpen?: () => void }) {
  const { w } = useApp();
  if (shopOnScreen() === userId) return null;
  return <Button size="sm" variant="secondary" icon="market" label={w.t('shop.see')} onPress={() => { onOpen?.(); openShop(nav, userId); }} testID="see-shop" />;
}
