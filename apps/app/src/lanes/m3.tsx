/** The app screens of build session M3 (YuhMarket, YuhStore and YuhWork). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { lazy } from 'react';
import type { LaneScreens } from './index';

const MarketHome = lazy(() => import('../screens/MarketHome').then((m) => ({ default: m.MarketHome })));
const MarketLibrary = lazy(() => import('../screens/MarketLibrary').then((m) => ({ default: m.MarketLibrary })));
const MarketOrder = lazy(() => import('../screens/MarketLibrary').then((m) => ({ default: m.MarketOrder })));
const MarketSelling = lazy(() => import('../screens/MarketSell').then((m) => ({ default: m.MarketSelling })));
const MarketEdit = lazy(() => import('../screens/MarketSell').then((m) => ({ default: m.MarketEdit })));

export const m3: LaneScreens = {
  'discover.market': { title: 'discover.market', show: (nav) => <MarketHome nav={nav} /> },
  'discover.market-library': { title: 'market.library', show: (nav) => <MarketLibrary nav={nav} /> },
  'discover.market-order': { title: 'market.orderTitle', show: (nav) => <MarketOrder nav={nav} /> },
  'discover.market-selling': { title: 'market.sellingTitle', show: (nav) => <MarketSelling nav={nav} /> },
  'discover.market-edit': { title: 'market.editTitle', show: (nav) => <MarketEdit nav={nav} /> },
};
