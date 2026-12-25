/** The Console tabs of M, the master session. */
import type { LaneTab } from './index';
import { FirstMeetingsView } from '../FirstMeetingsView';
import { StatusView } from '../StatusView';
import { YuhCheckView } from '../YuhCheckView';

export const YuhCheckTab: LaneTab = { id: 'm-yuhcheck', label: 'YuhCheck', role: 'safety', area: 'Safety', show: (announce) => <YuhCheckView announce={announce} /> };
export const FirstMeetingsTab: LaneTab = { id: 'm-first-meetings', label: 'First meetings', role: 'safety', area: 'Safety', show: (announce) => <FirstMeetingsView announce={announce} /> };
export const StatusTab: LaneTab = { id: 'm-status', label: 'Status page', role: 'connections', area: 'Connections', show: (announce) => <StatusView announce={announce} /> };
