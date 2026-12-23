/** The app screens of build session M3 (YuhMarket, YuhStore and YuhWork). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { lazy } from 'react';
import type { LaneScreens } from './index';
// Reads what an outside app asked for before any screen changes the address (Sign in with YuhShi).
import '../store';

const MarketHome = lazy(() => import('../screens/MarketHome').then((m) => ({ default: m.MarketHome })));
const MarketLibrary = lazy(() => import('../screens/MarketLibrary').then((m) => ({ default: m.MarketLibrary })));
const MarketOrder = lazy(() => import('../screens/MarketLibrary').then((m) => ({ default: m.MarketOrder })));
const MarketSelling = lazy(() => import('../screens/MarketSell').then((m) => ({ default: m.MarketSelling })));
const MarketEdit = lazy(() => import('../screens/MarketSell').then((m) => ({ default: m.MarketEdit })));
const StoreAppPage = lazy(() => import('../screens/StoreApp').then((m) => ({ default: m.StoreAppPage })));
const ConnectedApps = lazy(() => import('../screens/StoreApp').then((m) => ({ default: m.ConnectedApps })));
const StoreAllow = lazy(() => import('../screens/StoreApp').then((m) => ({ default: m.StoreAllow })));
const StoreRun = lazy(() => import('../screens/StoreRun').then((m) => ({ default: m.StoreRun })));
const StoreMaking = lazy(() => import('../screens/StoreMake').then((m) => ({ default: m.StoreMaking })));
const StoreEdit = lazy(() => import('../screens/StoreMake').then((m) => ({ default: m.StoreEdit })));

export const m3: LaneScreens = {
  'discover.market': { title: 'discover.market', show: (nav) => <MarketHome nav={nav} /> },
  'discover.market-library': { title: 'market.library', show: (nav) => <MarketLibrary nav={nav} /> },
  'discover.market-order': { title: 'market.orderTitle', show: (nav) => <MarketOrder nav={nav} /> },
  'discover.market-selling': { title: 'market.sellingTitle', show: (nav) => <MarketSelling nav={nav} /> },
  'discover.market-edit': { title: 'market.editTitle', show: (nav) => <MarketEdit nav={nav} /> },
  'discover.store-app': { title: 'store.appTitle', show: (nav) => <StoreAppPage nav={nav} /> },
  'discover.store-run': { title: 'store.runTitle', show: (nav) => <StoreRun nav={nav} /> },
  'discover.store-try': { title: 'store.tryIt', show: (nav) => <StoreRun nav={nav} /> },
  'discover.store-making': { title: 'store.makingTitle', show: (nav) => <StoreMaking nav={nav} /> },
  'discover.store-edit': { title: 'store.editTitle', show: (nav) => <StoreEdit nav={nav} /> },
  'discover.store-allow': { title: 'store.allowTitle', show: (nav) => <StoreAllow nav={nav} /> },
  'settings.apps': { title: 'store.connected', show: (nav) => <ConnectedApps nav={nav} /> },
};
