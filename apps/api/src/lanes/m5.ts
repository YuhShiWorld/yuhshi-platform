/** The server modules and timed jobs of build session M5 (plans, money and the Console). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { Lane } from './index';

export const m5: Lane = { modules: [], jobs: [] };
