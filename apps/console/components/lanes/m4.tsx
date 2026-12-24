/** The Console tabs of build session M4 (YuhLearn and YuhExplore). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { LaneTab } from './index';
import { DayView } from '../DayView';
import { LearnView } from '../LearnView';
import { LensesView } from '../LensesView';

export const m4: LaneTab[] = [{ id: 'm4-yuhlearn', label: 'YuhLearn', role: 'content', area: 'Content', show: (announce) => <LearnView announce={announce} /> }, { id: 'm4-day', label: 'YuhShi Day', role: 'safety', area: 'Safety', show: (announce) => <DayView announce={announce} /> }, { id: 'm4-lenses', label: 'Culture lenses', role: 'content', area: 'Content', show: (announce) => <LensesView announce={announce} as="content" /> }, { id: 'm4-lens-advice', label: 'Culture advice', role: 'culture', area: 'Content', show: (announce) => <LensesView announce={announce} as="culture" /> }];
