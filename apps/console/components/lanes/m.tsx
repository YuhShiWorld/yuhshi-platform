/** The Console tabs of M, the master session. */
import type { LaneTab } from './index';
import { YuhCheckView } from '../YuhCheckView';

export const YuhCheckTab: LaneTab = { id: 'm-yuhcheck', label: 'YuhCheck', role: 'safety', area: 'Safety', show: (announce) => <YuhCheckView announce={announce} /> };
