/** The server modules and timed jobs of build session M4 (YuhLearn and YuhExplore). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { Lane } from './index';
import { learnModule } from '../modules/learn';

export const m4: Lane = { modules: [learnModule], jobs: [] };
