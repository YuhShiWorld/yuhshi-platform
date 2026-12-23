/** The door to YuhCart (apps/app/src/cart.ts), before anything answers it: what M3 and M4 call. */
import { expect, it } from 'vitest';
import { addToCart, cartCount, inCart, onOpenCart, openCart } from '../src/cart';


it('takes a thing once, counts it, and opens as soon as someone listens', () => {
  expect(addToCart({ kind: 'listing', id: 'lst_1', title: 'Cloth patterns' })).toBe('added');
  expect(addToCart({ kind: 'listing', id: 'lst_1' })).toBe('already');
  expect(addToCart({ kind: 'ticket', id: 'evt_1', qty: 2 })).toBe('added');
  expect(addToCart({ kind: 'ticket', id: 'evt_1', qty: 3 })).toBe('added');
  expect(cartCount()).toBe(2);
  expect(inCart('listing', 'lst_1')).toBe(true);
  expect(inCart('course', 'lst_1')).toBe(false);
  let opened = 0;
  openCart();
  const off = onOpenCart(() => (opened += 1));
  openCart();
  expect(opened).toBe(2);
  off();
  for (let i = 0; i < 18; i++) addToCart({ kind: 'course', id: `c${i}` });
  expect(addToCart({ kind: 'course', id: 'one more' })).toBe('full');
});
