/** The Console tabs of build session M2 (YuhDrop, calls and the editor). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { LaneTab } from './index';
import { MusicView } from '../MusicView';

export const m2: LaneTab[] = [{ id: 'm2-music', label: 'Music', role: 'content', area: 'Content', show: (announce) => <MusicView announce={announce} /> }];
