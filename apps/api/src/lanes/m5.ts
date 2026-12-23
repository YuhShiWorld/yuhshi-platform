/** The server modules and timed jobs of build session M5 (plans, money and the Console). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import { billingModule, sweepOrders, sweepPlans } from '../modules/billing';
import { cartModule, sweepCarts } from '../modules/cart';
import { plansModule } from '../modules/plans';
import { switchesModule } from '../modules/switches';
import type { Lane } from './index';

export const m5: Lane = {
  modules: [billingModule, plansModule, cartModule, switchesModule],
  jobs: [
    // Payments finished after the app was closed, asked of the partner every minute.
    { name: 'pay-orders', every: 60_000, run: sweepOrders },
    // Paid plan periods that are over.
    { name: 'pay-plans', every: 60 * 60_000, run: sweepPlans },
    // YuhCarts nobody changed for 90 days, cleared without a notice.
    { name: 'pay-carts', every: 60 * 60_000, run: sweepCarts },
  ],
};
