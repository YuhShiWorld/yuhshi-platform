/** The Console tabs of M, the master session. */
import type { LaneTab } from './index';
import { FirstMeetingsView } from '../FirstMeetingsView';
import { MaintenanceView } from '../MaintenanceView';
import { StatusView } from '../StatusView';
import { ExhibitionsView } from '../ExhibitionsView';
import { TransparencyView } from '../TransparencyView';
import { WelcomeCircleView } from '../WelcomeCircleView';
import { TwinDaysView } from '../TwinDaysView';
import { YuhCheckView } from '../YuhCheckView';

export const YuhCheckTab: LaneTab = { id: 'm-yuhcheck', label: 'YuhCheck', role: 'safety', area: 'Safety', show: (announce) => <YuhCheckView announce={announce} /> };
export const FirstMeetingsTab: LaneTab = { id: 'm-first-meetings', label: 'First meetings', role: 'safety', area: 'Safety', show: (announce) => <FirstMeetingsView announce={announce} /> };
export const ExhibitionsTab: LaneTab = { id: 'm-exhibitions', label: 'Exhibitions', role: 'content', area: 'Content', show: (announce) => <ExhibitionsView announce={announce} /> };
export const TransparencyTab: LaneTab = { id: 'm-transparency', label: 'Transparency reports', role: 'safety', area: 'Safety', show: (announce) => <TransparencyView announce={announce} /> };
export const StatusTab: LaneTab = { id: 'm-status', label: 'Status page', role: 'connections', area: 'Connections', show: (announce) => <StatusView announce={announce} /> };
export const MaintenanceTab: LaneTab = { id: 'm-maintenance', label: 'Maintenance', role: 'maintenance', area: 'Connections', show: (announce) => <MaintenanceView announce={announce} /> };
export const WelcomeCircleTab: LaneTab = { id: 'm-welcome-circle', label: 'Welcome circle', role: 'safety', area: 'Safety', show: (announce) => <WelcomeCircleView announce={announce} /> };
export const TwinDaysTab: LaneTab = { id: 'm-twin-days', label: 'City twin days', role: 'content', area: 'Content', show: (announce) => <TwinDaysView announce={announce} /> };
