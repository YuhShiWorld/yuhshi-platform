/** The app screens of build session M3 (YuhMarket, YuhStore and YuhWork). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { lazy } from 'react';
import type { LaneScreens } from './index';
// Reads what an outside app asked for before any screen changes the address (Sign in with YuhShi).
import '../store';
// Which profile an address names.
import '../person';

const MarketHome = lazy(() => import('../screens/MarketHome').then((m) => ({ default: m.MarketHome })));
const MarketLibrary = lazy(() => import('../screens/MarketLibrary').then((m) => ({ default: m.MarketLibrary })));
const MarketOrder = lazy(() => import('../screens/MarketLibrary').then((m) => ({ default: m.MarketOrder })));
const Licensing = lazy(() => import('../screens/Licensing').then((m) => ({ default: m.Licensing })));
const LicencePage = lazy(() => import('../screens/Licensing').then((m) => ({ default: m.LicencePage })));
const LicenceAskPage = lazy(() => import('../screens/Licensing').then((m) => ({ default: m.LicenceAskPage })));
const LicenceRequest = lazy(() => import('../screens/Licensing').then((m) => ({ default: m.LicenceRequest })));
const MarketSelling = lazy(() => import('../screens/MarketSell').then((m) => ({ default: m.MarketSelling })));
const MarketEdit = lazy(() => import('../screens/MarketSell').then((m) => ({ default: m.MarketEdit })));
const StoreAppPage = lazy(() => import('../screens/StoreApp').then((m) => ({ default: m.StoreAppPage })));
const ConnectedApps = lazy(() => import('../screens/StoreApp').then((m) => ({ default: m.ConnectedApps })));
const BasicPhone = lazy(() => import('../screens/BasicPhone').then((m) => ({ default: m.BasicPhone })));
const Person = lazy(() => import('../screens/Person').then((m) => ({ default: m.Person })));
const ProfileModes = lazy(() => import('../screens/ProfileModes').then((m) => ({ default: m.ProfileModes })));
const BusinessApps = lazy(() => import('../screens/StoreTeam').then((m) => ({ default: m.BusinessApps })));
const StoreAllow = lazy(() => import('../screens/StoreApp').then((m) => ({ default: m.StoreAllow })));
const StoreRun = lazy(() => import('../screens/StoreRun').then((m) => ({ default: m.StoreRun })));
const StoreMaking = lazy(() => import('../screens/StoreMake').then((m) => ({ default: m.StoreMaking })));
const StoreEdit = lazy(() => import('../screens/StoreMake').then((m) => ({ default: m.StoreEdit })));
const WorkHome = lazy(() => import('../screens/WorkHome').then((m) => ({ default: m.WorkHome })));
const WorkServicePage = lazy(() => import('../screens/WorkService').then((m) => ({ default: m.WorkServicePage })));
const WorkAsk = lazy(() => import('../screens/WorkAsk').then((m) => ({ default: m.WorkAsk })));
const WorkMine = lazy(() => import('../screens/WorkMine').then((m) => ({ default: m.WorkMine })));
const WorkJobPage = lazy(() => import('../screens/WorkJob').then((m) => ({ default: m.WorkJobPage })));
const WorkQuote = lazy(() => import('../screens/WorkQuote').then((m) => ({ default: m.WorkQuote })));
const WorkOffers = lazy(() => import('../screens/WorkOffer').then((m) => ({ default: m.WorkOffers })));
const WorkEdit = lazy(() => import('../screens/WorkOffer').then((m) => ({ default: m.WorkEdit })));

export const m3: LaneScreens = {
  'discover.market': { title: 'discover.market', show: (nav) => <MarketHome nav={nav} /> },
  'discover.market-library': { title: 'market.library', show: (nav) => <MarketLibrary nav={nav} /> },
  'discover.market-order': { title: 'market.orderTitle', show: (nav) => <MarketOrder nav={nav} /> },
  'discover.market-licensing': { title: 'market.lic.title', show: (nav) => <Licensing nav={nav} /> },
  'discover.market-licence-ask': { title: 'market.lic.askTitle', show: (nav) => <LicenceAskPage nav={nav} /> },
  'discover.market-licence': { title: 'market.lic.oneTitle', show: (nav) => <LicencePage nav={nav} /> },
  'discover.market-licence-request': { title: 'market.lic.requestTitle', show: (nav) => <LicenceRequest nav={nav} /> },
  'discover.market-selling': { title: 'market.sellingTitle', show: (nav) => <MarketSelling nav={nav} /> },
  'discover.market-edit': { title: 'market.editTitle', show: (nav) => <MarketEdit nav={nav} /> },
  'discover.store-app': { title: 'store.appTitle', show: (nav) => <StoreAppPage nav={nav} /> },
  'discover.store-run': { title: 'store.runTitle', show: (nav) => <StoreRun nav={nav} /> },
  'discover.store-try': { title: 'store.tryIt', show: (nav) => <StoreRun nav={nav} /> },
  'discover.store-making': { title: 'store.makingTitle', show: (nav) => <StoreMaking nav={nav} /> },
  'discover.store-edit': { title: 'store.editTitle', show: (nav) => <StoreEdit nav={nav} /> },
  'discover.store-allow': { title: 'store.allowTitle', show: (nav) => <StoreAllow nav={nav} /> },
  'discover.person': { title: 'person.title', show: (nav) => <Person nav={nav} /> },
  'settings.profile-mode': { title: 'pmode.title', show: (nav) => <ProfileModes nav={nav} /> },
  'business.apps': { title: 'store.team.title', show: (nav) => <BusinessApps nav={nav} /> },
  'settings.basic-phone': { title: 'basicPhone.title', show: () => <BasicPhone /> },
  'settings.apps': { title: 'store.connected', show: (nav) => <ConnectedApps nav={nav} /> },
  'discover.work': { title: 'work.title', show: (nav) => <WorkHome nav={nav} /> },
  'discover.work-service': { title: 'work.serviceTitle', show: (nav) => <WorkServicePage nav={nav} /> },
  'discover.work-ask': { title: 'work.askTitle', show: (nav) => <WorkAsk nav={nav} /> },
  'discover.work-mine': { title: 'work.yours', show: (nav) => <WorkMine nav={nav} /> },
  'discover.work-job': { title: 'work.jobTitle', show: (nav) => <WorkJobPage nav={nav} /> },
  'discover.work-quote': { title: 'work.quoteTitle', show: (nav) => <WorkQuote nav={nav} /> },
  'discover.work-offers': { title: 'work.offers', show: (nav) => <WorkOffers nav={nav} /> },
  'discover.work-edit': { title: 'work.editTitle', show: (nav) => <WorkEdit nav={nav} /> },
};
