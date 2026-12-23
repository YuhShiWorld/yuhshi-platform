/** The server modules and timed jobs of build session M3 (YuhMarket, YuhStore and YuhWork). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { Lane } from './index';

export const m3: Lane = { modules: [], jobs: [] };
