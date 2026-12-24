/** The server modules and timed jobs of build session M2 (YuhDrop, calls and the editor). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { Lane } from './index';
import { dropsModule, dropsSweep } from '../modules/drops';
import { hopOpenSweep } from '../modules/now';

export const m2: Lane = {
  modules: [dropsModule],
  // YuhDrop: a reminder after a day for anyone who hasn't answered; drops never sent within 30 days are removed.
  jobs: [
    { name: 'dropsSweep', every: 3_600_000, run: dropsSweep },
    // YuhHop opens in your country: everyone who was waiting there is told once (B9).
    { name: 'hopOpenSweep', every: 3_600_000, run: (ctx) => hopOpenSweep(ctx) },
  ],
};
