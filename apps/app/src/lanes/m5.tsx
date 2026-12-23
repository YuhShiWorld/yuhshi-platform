/** The app screens of build session M5 (plans, money and the Console). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { lazy } from 'react';
import type { LaneScreens } from './index';

const Plans = lazy(() => import('../screens/Plans').then((m) => ({ default: m.Plans })));

export const m5: LaneScreens = {
  'profile.plans': { title: 'plans.title', show: (nav) => <Plans nav={nav} /> },
};
