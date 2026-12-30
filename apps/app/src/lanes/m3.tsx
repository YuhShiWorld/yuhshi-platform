/** The app screens of build session M3 (YuhMarket, YuhStore and YuhWork). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { part } from '../part';
import { lazy } from 'react';
import type { LaneScreens } from './index';
// Reads what an outside app asked for before any screen changes the address (Sign in with YuhShi).
import '../store';
// Which profile an address names.
import '../person';
// Which YuhSpace's status an address names.
import '../space-status';

const MarketHome = part('MarketHome.MarketHome', () => import('../screens/MarketHome').then((m) => m.MarketHome));
const MarketLibrary = part('MarketLibrary.MarketLibrary', () => import('../screens/MarketLibrary').then((m) => m.MarketLibrary));
const MarketOrder = part('MarketLibrary.MarketOrder', () => import('../screens/MarketLibrary').then((m) => m.MarketOrder));
const Licensing = part('Licensing.Licensing', () => import('../screens/Licensing').then((m) => m.Licensing));
const LicencePage = part('Licensing.LicencePage', () => import('../screens/Licensing').then((m) => m.LicencePage));
const LicenceAskPage = part('Licensing.LicenceAskPage', () => import('../screens/Licensing').then((m) => m.LicenceAskPage));
const LicenceRequest = part('Licensing.LicenceRequest', () => import('../screens/Licensing').then((m) => m.LicenceRequest));
const MarketSelling = part('MarketSell.MarketSelling', () => import('../screens/MarketSell').then((m) => m.MarketSelling));
const MarketEdit = part('MarketSell.MarketEdit', () => import('../screens/MarketSell').then((m) => m.MarketEdit));
const StoreAppPage = part('StoreApp.StoreAppPage', () => import('../screens/StoreApp').then((m) => m.StoreAppPage));
const ConnectedApps = part('StoreApp.ConnectedApps', () => import('../screens/StoreApp').then((m) => m.ConnectedApps));
const BasicPhone = part('BasicPhone.BasicPhone', () => import('../screens/BasicPhone').then((m) => m.BasicPhone));
const Person = part('Person.Person', () => import('../screens/Person').then((m) => m.Person));
const ProfileModes = part('ProfileModes.ProfileModes', () => import('../screens/ProfileModes').then((m) => m.ProfileModes));
const SpaceStatus = part('SpaceStatus.SpaceStatus', () => import('../screens/SpaceStatus').then((m) => m.SpaceStatus));
const BusinessApps = part('StoreTeam.BusinessApps', () => import('../screens/StoreTeam').then((m) => m.BusinessApps));
const StoreAllow = part('StoreApp.StoreAllow', () => import('../screens/StoreApp').then((m) => m.StoreAllow));
const StoreRun = part('StoreRun.StoreRun', () => import('../screens/StoreRun').then((m) => m.StoreRun));
const StoreMaking = part('StoreMake.StoreMaking', () => import('../screens/StoreMake').then((m) => m.StoreMaking));
const StoreEdit = part('StoreMake.StoreEdit', () => import('../screens/StoreMake').then((m) => m.StoreEdit));
const WorkHome = part('WorkHome.WorkHome', () => import('../screens/WorkHome').then((m) => m.WorkHome));
const WorkServicePage = part('WorkService.WorkServicePage', () => import('../screens/WorkService').then((m) => m.WorkServicePage));
const WorkAsk = part('WorkAsk.WorkAsk', () => import('../screens/WorkAsk').then((m) => m.WorkAsk));
const WorkMine = part('WorkMine.WorkMine', () => import('../screens/WorkMine').then((m) => m.WorkMine));
const WorkJobPage = part('WorkJob.WorkJobPage', () => import('../screens/WorkJob').then((m) => m.WorkJobPage));
const WorkQuote = part('WorkQuote.WorkQuote', () => import('../screens/WorkQuote').then((m) => m.WorkQuote));
const WorkOffers = part('WorkOffer.WorkOffers', () => import('../screens/WorkOffer').then((m) => m.WorkOffers));
const WorkEdit = part('WorkOffer.WorkEdit', () => import('../screens/WorkOffer').then((m) => m.WorkEdit));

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
  'world.space-status': { title: 'sst.title', show: (nav) => <SpaceStatus nav={nav} /> },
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
