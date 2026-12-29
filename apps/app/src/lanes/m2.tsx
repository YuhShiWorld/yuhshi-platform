/** The app screens of build session M2 (YuhDrop, calls and the editor). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { lazy } from 'react';
import type { LaneScreens } from './index';
import { Loads } from '../components/Loads';

const ContinueAllow = lazy(() => import('../screens/Continue').then((m) => ({ default: m.ContinueAllow })));
const ContinueDevice = lazy(() => import('../screens/Continue').then((m) => ({ default: m.ContinueDevice })));
const Developers = lazy(() => import('../screens/Continue').then((m) => ({ default: m.Developers })));

export const m2: LaneScreens = {
  // Continue with YuhShi (registers/continue.v1.json).
  'continue.allow': { title: 'continue.title', show: (nav) => <Loads><ContinueAllow nav={nav} /></Loads> },
  'continue.device': { title: 'continue.deviceTitle', show: (nav) => <Loads><ContinueDevice nav={nav} /></Loads> },
  'settings.developers': { title: 'continue.title', show: (nav) => <Loads><Developers nav={nav} /></Loads> },
};
