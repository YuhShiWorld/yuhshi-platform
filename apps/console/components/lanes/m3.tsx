/** The Console tabs of build session M3 (YuhMarket, YuhStore and YuhWork). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { LaneTab } from './index';
import { BasicPhonesView } from '../BasicPhonesView';
import { MarketItemsView, MarketSafetyView } from '../MarketViews';
import { StoreAppsView, StoreSafetyView } from '../StoreViews';
import { WorkSafetyView, WorkServicesView } from '../WorkViews';

export const m3: LaneTab[] = [
  { id: 'm3-basic-phones', label: 'Basic phones', role: 'connections', area: 'Connections', show: (announce) => <BasicPhonesView announce={announce} /> },
  { id: 'm3-market', label: 'YuhMarket', role: 'content', area: 'Content', show: (announce) => <MarketItemsView announce={announce} /> },
  { id: 'm3-market-safety', label: 'YuhMarket safety', role: 'safety', area: 'Safety', show: (announce) => <MarketSafetyView announce={announce} /> },
  { id: 'm3-store', label: 'YuhStore', role: 'content', area: 'Content', show: (announce) => <StoreAppsView announce={announce} /> },
  { id: 'm3-store-safety', label: 'YuhStore safety', role: 'safety', area: 'Safety', show: (announce) => <StoreSafetyView announce={announce} /> },
  { id: 'm3-work', label: 'YuhWork', role: 'content', area: 'Content', show: (announce) => <WorkServicesView announce={announce} /> },
  { id: 'm3-work-safety', label: 'YuhWork safety', role: 'safety', area: 'Safety', show: (announce) => <WorkSafetyView announce={announce} /> },
];
