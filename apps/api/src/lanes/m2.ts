/** The server modules and timed jobs of build session M2 (YuhDrop, calls and the editor). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { Lane } from './index';
import { dropsModule, dropsSweep } from '../modules/drops';
import { hopOpenSweep } from '../modules/now';
import { musicModule, musicSweep } from '../modules/music';
import { shareDirectModule, shareSweep } from '../modules/share-direct';
import { continueModule, continueSweep } from '../modules/continue';

export const m2: Lane = {
  modules: [dropsModule, shareDirectModule, continueModule, musicModule],
  // YuhDrop: a reminder after a day for anyone who hasn't answered; drops never sent within 30 days are removed.
  jobs: [
    { name: 'dropsSweep', every: 3_600_000, run: dropsSweep },
    // YuhHop opens in your country: everyone who was waiting there is told once (B9).
    { name: 'hopOpenSweep', every: 3_600_000, run: (ctx) => hopOpenSweep(ctx) },
    // Share Out, direct posting: each post's next step on the platform, every 15 seconds; old ones go after 30 days.
    { name: 'shareSweep', every: 15_000, run: (ctx) => shareSweep(ctx) },
    // Continue with YuhShi: companies are told when someone stops continuing with them; old asks and keys go.
    { name: 'continueSweep', every: 60_000, run: (ctx) => continueSweep(ctx) },
    // Music from partners: what was heard and used is told to the partner in batches; old lists and links go.
    { name: 'musicSweep', every: 300_000, run: (ctx) => musicSweep(ctx) },
  ],
};
