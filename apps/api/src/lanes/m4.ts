/** The server modules and timed jobs of build session M4 (YuhLearn and YuhExplore). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { Lane } from './index';
import { sweepLearnSales } from '../learn-sales';
import { exploreModule, sweepExploreReminders } from '../modules/explore';
import { learnModule } from '../modules/learn';
import { learnPublicModule } from '../modules/learn-public';

export const m4: Lane = { modules: [learnModule, learnPublicModule, exploreModule], jobs: [{ name: 'explore-reminders', every: 60_000, run: sweepExploreReminders }, { name: 'learn-sales', every: 60_000, run: sweepLearnSales }] };
