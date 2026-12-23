/** The Console tabs of build session M4 (YuhLearn and YuhExplore). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { LaneTab } from './index';
import { DayView } from '../DayView';
import { LearnView } from '../LearnView';

export const m4: LaneTab[] = [{ id: 'm4-yuhlearn', label: 'YuhLearn', role: 'content', area: 'Content', show: (announce) => <LearnView announce={announce} /> }, { id: 'm4-day', label: 'YuhShi Day', role: 'safety', area: 'Safety', show: (announce) => <DayView announce={announce} /> }];
