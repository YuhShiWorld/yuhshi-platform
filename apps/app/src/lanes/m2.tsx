/** The app screens of build session M2 (YuhDrop, calls and the editor). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { part } from '../part';
import { Suspense } from 'react';
import type { LaneScreens } from './index';

const ContinueAllow = part('Continue.ContinueAllow', () => import('../screens/Continue').then((m) => m.ContinueAllow));
const ContinueDevice = part('Continue.ContinueDevice', () => import('../screens/Continue').then((m) => m.ContinueDevice));
const Developers = part('Continue.Developers', () => import('../screens/Continue').then((m) => m.Developers));

export const m2: LaneScreens = {
  // Continue with YuhShi (registers/continue.v1.json).
  'continue.allow': { title: 'continue.title', show: (nav) => <Suspense fallback={null}><ContinueAllow nav={nav} /></Suspense> },
  'continue.device': { title: 'continue.deviceTitle', show: (nav) => <Suspense fallback={null}><ContinueDevice nav={nav} /></Suspense> },
  'settings.developers': { title: 'continue.title', show: (nav) => <Suspense fallback={null}><Developers nav={nav} /></Suspense> },
};
