/** The server modules and timed jobs of build session M2 (YuhDrop, calls and the editor). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { Lane } from './index';

export const m2: Lane = { modules: [], jobs: [] };
