/**
 * YuhCart's two buttons for any screen that sells something (../cart.ts): `AddToCart` beside Buy, and `CartButton`, the
 * icon with how many things are inside, for a top bar.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { billing as B, type CartKind } from '@yuhshi/registers/billing';
import { space } from '@yuhshi/tokens';
import { announcePlayback, Button, IconButton, Text, useTheme, type IconName } from '@yuhshi/ui';
import { addToCart, openCart, useCart } from '../cart';
import { useApp } from '../context';

/** YuhCart's icon, in one place: the shopping bag until the icon set has a cart of its own. */
export const CART_ICON: IconName = 'market';

/** "Add to YuhCart", then "In YuhCart", which opens it. Never bigger or louder than Buy beside it. */
export function AddToCart({ kind, id, qty, title, fullWidth, size = 'md', testID = 'cart-add' }: { kind: CartKind; id: string; qty?: number; title?: string; fullWidth?: boolean; size?: 'sm' | 'md'; testID?: string }) {
  const { w } = useApp();
  const [full, setFull] = useState(false);
  const inside = useCart().items.find((i) => i.kind === kind && i.id === id && i.state === 'in');
  const same = inside && (qty === undefined || qty === inside.qty);
  return (
    <View style={{ gap: space.xs, ...(fullWidth ? { width: '100%' } : {}) }}>
      <Button
        variant="secondary"
        size={size}
        fullWidth={fullWidth}
        icon={same ? 'check' : 'add'}
        label={w.t(same ? 'cart.inside' : 'cart.add')}
        {...(same ? { accessibilityHint: w.t('cart.insideHint') } : {})}
        onPress={() => (same ? openCart() : setFull(addToCart({ kind, id, qty, title }) === 'full'))}
        testID={testID}
      />
      {full && !same ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID={`${testID}-full`}>{w.t('cart.full', { n: w.number(B.cart.max) })}</Text> : null}
    </View>
  );
}

/** The icon for a top bar, read as "YuhCart, 3 items". `color` where it sits on a picture. */
export function CartButton({ color, testID = 'cart-open' }: { color?: string; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const cart = useCart();
  const n = cart.items.filter((i) => i.state === 'in').length;
  const words = n ? w.tn('cart.open', n) : w.t('cart.title');
  // Said politely when it changes while the person is here, never when it first arrives.
  const before = useRef<number | null>(null);
  useEffect(() => {
    if (cart.loading) return;
    if (before.current !== null && before.current !== n) announcePlayback(words);
    before.current = n;
  }, [n, words, cart.loading]);
  return (
    <View style={{ alignSelf: 'flex-start' }}>
      <IconButton icon={CART_ICON} color={color} accessibilityLabel={words} onPress={openCart} testID={testID} />
      {n ? (
        // The number is part of the icon, so it keeps its size with large text; the button's own name says it.
        <View pointerEvents="none" aria-hidden style={{ position: 'absolute', top: space.xxs, end: space.xxs, minWidth: space.lg, height: space.lg, paddingHorizontal: space.xs, borderRadius: space.lg / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand.fill }}>
          <Text variant="meta.timestamp" color={colors.brand.onFill} maxFontSizeMultiplier={1} testID={`${testID}-count`}>{w.number(n)}</Text>
        </View>
      ) : null}
    </View>
  );
}
