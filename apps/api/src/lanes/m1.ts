/** The server modules and timed jobs of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import { chatModule } from '../modules/chat';
import type { Lane } from './index';

export const m1: Lane = { modules: [chatModule], jobs: [] };
