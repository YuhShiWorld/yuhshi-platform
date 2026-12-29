/**
 * The signed-in app: the four tabs and the ＋ (YuhHome · YuhWorld · ＋ · Keep ups · Profile, HOME 2026-12-19) with a history each, Back that always has somewhere to go, the Android
 * back button, and on the web an address for every screen (reload, share and the browser's Back all work).
 */
import { openShared, sharedLink } from '../shared-link';
import { SharedLinkHost } from '../components/SharedLinkHost';
import { addressOf, addressToPutRight, chooseFromAddress, onThings } from '../thing-address';
import { serviceFor as supportServiceFor } from '@yuhshi/registers/support';
import { writeToSupport } from '../support';
import { IncomingCalls } from '../calls/Incoming';
import { PubHost } from '../calls/PubStage';
import { BringHost } from '../components/BringHost';
import { CheckoutHost } from '../components/Checkout';
import { InviteHost } from '../components/InviteHost';
import { InstallHost } from '../components/InstallHost';
import { ViolationHost } from '../components/Violation';
import { useBusy } from '../popups';
import { DuetHost } from '../components/DuetHost';
import { LeavingHost } from '../components/LeavingHost';
import { YarnHost } from './YarnPlayer';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Platform as RNPlatform, View } from 'react-native';
import { stopSpeaking } from '../speak';
import { hideShown, moodStyle, useCinema, useReducedMotion, useTheme } from '@yuhshi/ui';
import { space } from '@yuhshi/tokens';
import type { WordKey } from '@yuhshi/i18n';
import { useApp } from '../context';
import { onHardToFind } from '../hard-to-find';
import { floatsOver, setFloatFoot, setFloatPictureOk, setMini, useMini } from '../mini-player';
import { openYarns } from '../yarns';
import { MyPhrases } from '../components/Phrases';
import { back as goBack, current, initialNav, keepsPlace, navForPath, open, placeToReturn, screen, screenForPath, switchTab, TABS, type NavState, type Tab } from '../nav';
import { AboutScreen, ReadingBar } from '../components/AboutScreen';
import { JumpTo, useJumpKeys } from '../components/JumpTo';
import { EditorHost } from '../create/host';
import { Create } from '../create/camera/Create';
import { appOpened, onCreateRequest, onWatchOpen, requestWatch } from '../viewer-bus';
import { useLaterOffline } from '../later-offline';
import { chosenPlace } from '../world-bus';
import { VideoEditorHost } from '../create/video/host';
import { BarOverVideo, BarPlain, BarVideo, ConnectionBanner, HomeBar, LargeTitleContext, Padded, TabBar, TopBar, useWide } from '../components/Chrome';
import { YuhHome } from './Home';
import { setImmersive } from '../mood';
import { useTabDots } from '../dots';
import { TabShown, useKeyboardOpen, useWritingBarShown } from '../typing';
import { TabHome } from './TabHome';
import { Profile } from './Profile';
import { NotFound } from './NotFound';
import { Page } from '../components/Chrome';
import { Waiting } from '@yuhshi/ui';
import { onConfirmSetUp } from '../components/Confirm';
import { FeedbackScreen, FeedbackSheet, type FeedbackStart } from '../components/Feedback';
import { feedback as FB, serviceFor } from '@yuhshi/registers/feedback';
import { KeepUpSettingsHost } from '../components/KeepUp';
import { setLanguageSettingsOpener } from '../components/Translation';
import { RegisterMusic } from './Rights';
import { laneScreens, laneTitles } from '../lanes/index';

// Screens beyond the tab homes load when first opened, so the first screen downloads less (route budget, L16).
// The YuhShi and World tabs carry the photo and voice tools, so they load only when opened.
const YuhshiHome = lazy(() => import('./Yuhshi').then((m) => ({ default: m.YuhshiHome })));
const Passport = lazy(() => import('./Passport').then((m) => ({ default: m.PassportPage })));
const DiscoverHome = lazy(() => import('./Discover').then((m) => ({ default: m.DiscoverHome })));
const FloatingWindow = lazy(() => import('../components/Floating').then((m) => ({ default: m.FloatingWindow })));
// YuhHome's families, full screen (HOME): YuhLive, YuhSave and YuhLessons; the video families open YuhVids.
const LiveFamily = lazy(() => import('./HomeFamilies').then((m) => ({ default: m.LiveFamily })));
const SaveFamily = lazy(() => import('./HomeFamilies').then((m) => ({ default: m.SaveFamily })));
const LessonsFamily = lazy(() => import('./HomeFamilies').then((m) => ({ default: m.LessonsFamily })));
const KeepUps = lazy(() => import('./KeepUps').then((m) => ({ default: m.KeepUps })));
const World = lazy(() => import('./World').then((m) => ({ default: m.World })));
const YarnArchive = lazy(() => import('./YarnArchive').then((m) => ({ default: m.YarnArchive })));
const PubReplays = lazy(() => import('./PubReplays').then((m) => ({ default: m.PubReplays })));
// YuhHop carries the call, so it loads only when opened.
const Now = lazy(() => import('./Now').then((m) => ({ default: m.Now })));
const Countries = lazy(() => import('./Countries').then((m) => ({ default: m.Countries })));
const PostVideo = lazy(() => import('./Discover').then((m) => ({ default: m.PostVideo })));
const MyVideos = lazy(() => import('./Discover').then((m) => ({ default: m.MyVideos })));
const VideoSettings = lazy(() => import('./Discover').then((m) => ({ default: m.VideoSettings })));
const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })));
const Notifications = lazy(() => import('./Notifications').then((m) => ({ default: m.Notifications })));
const NotificationSettings = lazy(() => import('./Notifications').then((m) => ({ default: m.NotificationSettings })));
const Display = lazy(() => import('./Display').then((m) => ({ default: m.Display })));
const Security = lazy(() => import('./Security').then((m) => ({ default: m.Security })));
const SafetyHub = lazy(() => import('./Safety').then((m) => ({ default: m.Safety })));
const WorldDays = lazy(() => import('./WorldDays').then((m) => ({ default: m.WorldDays })));
const Voices = lazy(() => import('./Voices').then((m) => ({ default: m.Voices })));
const Exhibitions = lazy(() => import('./Exhibitions').then((m) => ({ default: m.Exhibitions })));
const Exhibition = lazy(() => import('./Exhibitions').then((m) => ({ default: m.Exhibition })));
const ExhibitionsMine = lazy(() => import('./ExhibitionEdit').then((m) => ({ default: m.ExhibitionsMine })));
const ExhibitionEdit = lazy(() => import('./ExhibitionEdit').then((m) => ({ default: m.ExhibitionEdit })));
const Quilt = lazy(() => import('./Quilt').then((m) => ({ default: m.Quilt })));
const WelcomeCircle = lazy(() => import('./WelcomeCircle').then((m) => ({ default: m.WelcomeCircle })));
const YuhCheck = lazy(() => import('./YuhCheck').then((m) => ({ default: m.YuhCheck })));
const ReportSomeone = lazy(() => import('./Safety').then((m) => ({ default: m.ReportSomeone })));
const BlockedPeople = lazy(() => import('./Safety').then((m) => ({ default: m.BlockedPeople })));
const MyReports = lazy(() => import('./Safety').then((m) => ({ default: m.MyReports })));
const AccountStatusScreen = lazy(() => import('./AccountStatus').then((m) => ({ default: m.AccountStatusScreen })));
const GetHelpNow = lazy(() => import('./Help').then((m) => ({ default: m.GetHelpNow })));
const AgeCheck = lazy(() => import('./Help').then((m) => ({ default: m.AgeCheck })));
const PictureScreen = lazy(() => import('./Picture').then((m) => ({ default: m.PictureScreen })));
const LegalNoticeScreen = lazy(() => import('./Legal').then((m) => ({ default: m.LegalNoticeScreen })));
const CoverScreen = lazy(() => import('./Picture').then((m) => ({ default: m.CoverScreen })));
const AvatarMaker = lazy(() => import('./Picture').then((m) => ({ default: m.AvatarMaker })));
const Storage = lazy(() => import('./Storage').then((m) => ({ default: m.Storage })));
const SignOut = lazy(() => import('./SignOut').then((m) => ({ default: m.SignOut })));
const LanguageCountry = lazy(() => import('./LanguageCountry').then((m) => ({ default: m.LanguageCountry })));
const Names = lazy(() => import('./Names').then((m) => ({ default: m.Names })));
const YuhExchanges = lazy(() => import('./DiscoverSections').then((m) => ({ default: m.YuhExchanges })));
const YuhInvites = lazy(() => import('./DiscoverSections').then((m) => ({ default: m.YuhInvites })));
const YuhConnect = lazy(() => import('./DiscoverSections').then((m) => ({ default: m.YuhConnect })));
const YuhMeet = lazy(() => import('./DiscoverMore').then((m) => ({ default: m.YuhMeet })));
const MeetProfile = lazy(() => import('./DiscoverMore').then((m) => ({ default: m.MeetProfile })));
const YuhWallet = lazy(() => import('./Wallet').then((m) => ({ default: m.YuhWallet })));
const YuhInterests = lazy(() => import('./DiscoverMore').then((m) => ({ default: m.YuhInterests })));
const YuhKin = lazy(() => import('./DiscoverMore').then((m) => ({ default: m.YuhKin })));
const KinPropose = lazy(() => import('./Kin').then((m) => ({ default: m.KinPropose })));
const YuhMissions = lazy(() => import('./DiscoverMore').then((m) => ({ default: m.YuhMissions })));
const YuhSpotlight = lazy(() => import('./DiscoverMore').then((m) => ({ default: m.YuhSpotlight })));
const CountryPage = lazy(() => import('./WorldSections').then((m) => ({ default: m.CountryPage })));
const YuhRoots = lazy(() => import('./WorldSections').then((m) => ({ default: m.YuhRoots })));
const YuhLingo = lazy(() => import('./WorldSections').then((m) => ({ default: m.YuhLingo })));
const YuhDaily = lazy(() => import('./WorldSections').then((m) => ({ default: m.YuhDaily })));
const YuhDiscoveries = lazy(() => import('./WorldSections').then((m) => ({ default: m.YuhDiscoveries })));
const YuhSpaces = lazy(() => import('./Spaces').then((m) => ({ default: m.YuhSpaces })));
const SpacePage = lazy(() => import('./Spaces').then((m) => ({ default: m.SpacePage })));
const NewSpace = lazy(() => import('./Spaces').then((m) => ({ default: m.NewSpace })));
const SpaceThread = lazy(() => import('./Spaces').then((m) => ({ default: m.SpaceThread })));
const YuhEvents = lazy(() => import('./Events').then((m) => ({ default: m.YuhEvents })));
const EventPage = lazy(() => import('./Events').then((m) => ({ default: m.EventPage })));
const HostEvent = lazy(() => import('./Events').then((m) => ({ default: m.HostEvent })));
const Username = lazy(() => import('./Username').then((m) => ({ default: m.Username })));

export interface Navigate {
  open(id: string): void;
  back(): void;
  /** Goes to another tab where it was (YuhWorld from Keep ups); the tab you are on stays as it is. */
  switchTo(tab: Tab): void;
  /** Opens Search (the search circle at the top right of the main screens and the viewer). */
  search(): void;
  /** Opens YuhFeedback (B26) about the screen in view: Suggest or tell us, or Rate this. */
  feedback(start?: FeedbackStart, prefill?: { kind: string; words: string }): void;
}

const TITLE_KEYS: Record<string, WordKey> = {
  'tab.home': 'tabs.discover',
  'tab.discover': 'home.vids',
  'home.live': 'home.live',
  'home.save': 'home.save',
  'home.lessons': 'home.lessons',
  'discover.market': 'discover.market',
  'discover.exchanges': 'discover.section.exchanges',
  'discover.exchange': 'exchanges.start',
  'discover.invites': 'discover.section.invites',
  'discover.connect': 'discover.section.connect',
  'discover.meet': 'discover.section.meet',
  'discover.meet-profile': 'discover.section.meet-profile',
  'discover.interests': 'discover.section.interests',
  'discover.kin': 'kin.title',
  'discover.kin-propose': 'kin.proposeTitle',
  'discover.missions': 'discover.section.missions',
  'discover.spotlight': 'discover.section.spotlight',
  'tab.world': 'tabs.world',
  'world.now': 'now.title',
  'world.yuhshi': 'tabs.yuhshi',
  'world.passport': 'world.passport',
  'world.welcome': 'welcome.title',
  'explore.exhibitions': 'exb.title',
  'explore.exhibition': 'exb.one',
  'explore.exhibitions-mine': 'exb.yours',
  'explore.exhibition-edit': 'exb.one',
  'discover.quilt': 'quilt.title',
  'discover.voices': 'voices.title',
  'world.days': 'days.title',
  'world.countries': 'world.section.atlas',
  'world.country': 'world.section.country',
  'world.roots': 'world.section.roots',
  'world.lingo': 'world.section.lingo',
  'world.daily': 'world.section.daily',
  'world.discoveries': 'world.section.discoveries',
  'world.spaces': 'world.section.space',
  'world.space': 'world.section.spaceOne',
  'world.space-new': 'spaces.createTitle',
  'world.space-thread': 'spaces.discussionTitle',
  'world.events': 'world.section.events',
  'world.event': 'world.section.event',
  'world.event-new': 'events.hostTitle',
  'world.phrasebook': 'world.bridge',
  'tab.keepups': 'tabs.keepups',
  'tab.profile': 'tabs.profile',
  'discover.post': 'studio.title',
  'discover.mine': 'video.mine',
  settings: 'settings.title',
  'settings.video': 'video.settings',
  'settings.language': 'settings.language',
  'settings.display': 'settings.appearance',
  'settings.security': 'settings.security',
  'settings.storage': 'settings.storage',
  notifications: 'notifications.title',
  'settings.notifications': 'notifications.settingsTitle',
  'settings.feedback': 'yuhFeedback.title',
  'settings.safety': 'safety.title',
  'settings.yuhcheck': 'yc.title',
  'settings.safety.report': 'safety.report',
  'settings.safety.blocked': 'safety.blocked',
  'settings.safety.reports': 'safety.myReports',
  'settings.safety.decisions': 'safety.decisions',
  'settings.safety.legal': 'legal.title',
  'settings.safety.rights': 'rights.title',
  'settings.safety.help': 'help.title',
  'settings.age-check': 'age.title',
  'settings.sign-out': 'signOut.title',
  'profile.yarns': 'yarns.archiveScreen',
  'profile.replays': 'replays.screen',
  'profile.wallet': 'wallet.title',
  'profile.names': 'names.title',
  'profile.username': 'username.title',
  'profile.picture': 'picture.title',
  'profile.avatar': 'avatar.title',
  'profile.cover': 'cover.title',
  // The build sessions' own screens (src/lanes).
  ...laneTitles,
};

/** A screen's title: its word, or for a YuhAtlas page the place's own name (MVP2). */
function screenTitle(w: { t: (k: WordKey) => string; country: (code: string) => string }, id: string): string {
  const place = id === 'world.country' ? chosenPlace() : null;
  return place ? w.country(place) : w.t(TITLE_KEYS[id]!);
}

function body(id: string, nav: Navigate): ReactNode {
  const lane = laneScreens[id];
  if (lane) return lane.show(nav);
  switch (id) {
    case 'tab.world':
      return <World nav={nav} />;
    case 'tab.keepups':
      return <KeepUps nav={nav} />;
    case 'world.days':
      return <WorldDays nav={nav} />;
    case 'discover.voices':
      return <Voices nav={nav} />;
    case 'explore.exhibitions':
      return <Exhibitions nav={nav} />;
    case 'explore.exhibition':
      return <Exhibition nav={nav} />;
    case 'explore.exhibitions-mine':
      return <ExhibitionsMine nav={nav} />;
    case 'explore.exhibition-edit':
      return <ExhibitionEdit nav={nav} />;
    case 'discover.quilt':
      return <Quilt nav={nav} />;
    case 'world.welcome':
      return <WelcomeCircle nav={nav} />;
    case 'world.passport':
      return <Passport nav={nav} />;
    case 'world.countries':
      return <Countries nav={nav} />;
    case 'world.country':
      return <CountryPage nav={nav} />;
    case 'world.roots':
      return <YuhRoots nav={nav} />;
    case 'world.lingo':
      return <YuhLingo nav={nav} />;
    case 'world.daily':
      return <YuhDaily nav={nav} />;
    case 'world.discoveries':
      return <YuhDiscoveries nav={nav} />;
    case 'world.spaces':
      return <YuhSpaces nav={nav} />;
    case 'world.space':
      return <SpacePage nav={nav} />;
    case 'world.space-new':
      return <NewSpace nav={nav} />;
    case 'world.space-thread':
      return <SpaceThread nav={nav} />;
    case 'world.events':
      return <YuhEvents nav={nav} />;
    case 'world.event':
      return <EventPage nav={nav} />;
    case 'world.event-new':
      return <HostEvent nav={nav} />;
    case 'home.live':
      return <LiveFamily nav={nav} />;
    case 'home.save':
      return <SaveFamily nav={nav} />;
    case 'home.lessons':
      return <LessonsFamily nav={nav} />;
    case 'world.now':
      return <Now nav={nav} />;
    case 'world.yuhshi':
    case 'discover.exchange':
      return <YuhshiHome nav={nav} />;
    case 'discover.exchanges':
      return <YuhExchanges nav={nav} />;
    case 'discover.invites':
      return <YuhInvites nav={nav} />;
    case 'discover.connect':
      return <YuhConnect nav={nav} />;
    case 'discover.meet':
      return <YuhMeet nav={nav} />;
    case 'discover.meet-profile':
      return <MeetProfile nav={nav} />;
    case 'discover.interests':
      return <YuhInterests nav={nav} />;
    case 'discover.kin':
      return <YuhKin nav={nav} />;
    case 'discover.kin-propose':
      return <KinPropose nav={nav} />;
    case 'discover.missions':
      return <YuhMissions nav={nav} />;
    case 'discover.spotlight':
      return <YuhSpotlight nav={nav} />;
    case 'tab.discover':
      return <DiscoverHome nav={nav} active />;
    case 'discover.post':
      return <PostVideo nav={nav} />;
    case 'discover.mine':
      return <MyVideos nav={nav} />;
    case 'settings.video':
      return <VideoSettings />;
    case 'world.phrasebook':
      return <TabHome tab="phrasebook" top={<MyPhrases />} />;
    case 'tab.profile':
      return <Profile nav={nav} />;
    case 'settings':
      return <Settings nav={nav} />;
    case 'notifications':
      return <Notifications nav={nav} />;
    case 'settings.notifications':
      return <NotificationSettings nav={nav} />;
    case 'settings.feedback':
      return (
        <Page testID="screen-settings.feedback">
          <FeedbackScreen onOpen={(start) => nav.feedback(start)} />
        </Page>
      );
    case 'settings.language':
      return (
        <Page testID="screen-settings.language">
          <LanguageCountry />
        </Page>
      );
    case 'settings.display':
      return <Display />;
    case 'settings.security':
      return <Security />;
    case 'settings.storage':
      return <Storage />;
    case 'settings.safety':
      return <SafetyHub nav={nav} />;
    case 'settings.yuhcheck':
      return <YuhCheck nav={nav} />;
    case 'settings.safety.report':
      return <ReportSomeone nav={nav} />;
    case 'settings.safety.blocked':
      return <BlockedPeople />;
    case 'settings.safety.reports':
      return <MyReports />;
    case 'settings.safety.decisions':
      return <AccountStatusScreen nav={nav} />;
    case 'settings.safety.legal':
      return <LegalNoticeScreen />;
    case 'settings.safety.rights':
      return <RegisterMusic />;
    case 'settings.safety.help':
      return <GetHelpNow nav={nav} />;
    case 'settings.age-check':
      return <AgeCheck />;
    case 'settings.sign-out':
      return <SignOut nav={nav} />;
    case 'profile.wallet':
      return <YuhWallet nav={nav} />;
    case 'profile.yarns':
      return <YarnArchive />;
    case 'profile.replays':
      return <PubReplays />;
    case 'profile.names':
      return <Names nav={nav} />;
    case 'profile.username':
      return <Username nav={nav} />;
    case 'profile.picture':
      return <PictureScreen nav={nav} />;
    case 'profile.avatar':
      return <AvatarMaker nav={nav} />;
    case 'profile.cover':
      return <CoverScreen />;
    default:
      return null;
  }
}

export function Shell() {
  // Watch later works offline: its newest videos are kept as downloads on Wi-Fi (owner, 2026-12-17).
  useLaterOffline();
  const { w, platform, setHidden, hidden, prefs, setPrefs } = useApp();
  const { colors } = useTheme();
  const cinema = useCinema();
  const reducedMotion = useReducedMotion();
  const wide = useWide();
  const typing = useKeyboardOpen();
  const writing = useWritingBarShown();
  // A shared address (a video, a YuhYarn, a person, a list) opens over YuhHome (SharedLinkHost).
  const [shared] = useState(() => {
    const link = sharedLink(platform.location.path());
    if (link) openShared(link);
    return link !== null;
  });
  const [notFound, setNotFound] = useState(() => platform.kind === 'web' && !shared && !screenForPath(platform.location.path()));
  const [state, setState] = useState<NavState>(() => {
    // Continue where you left off: only when YuhShi opens at its start, never over a link or typed address.
    const path = platform.location.path();
    const atStart = path === '/' || path.startsWith('/signin') || path.startsWith('/signup');
    // Opening YuhShi, signing in or signing up lands on YuhHome (HOME, owner 2026-12-19), unless the person was somewhere
    // else a moment ago.
    const last = atStart ? placeToReturn(platform.prefs.get('yuh_last_place'), Date.now()) : null;
    if (last) {
      // Back to the very thing that was open, not only its screen.
      const was = (JSON.parse(platform.prefs.get('yuh_last_place')!) as { path: string }).path;
      if (was.includes('?')) {
        platform.location.replace(was);
        chooseFromAddress(current(last), was.slice(was.indexOf('?')));
      }
    }
    return (atStart ? last ?? initialNav('discover') : null) ?? navForPath(path) ?? initialNav('discover');
  });
  const [popped, setPopped] = useState(0);
  const [, setThings] = useState(0);
  useEffect(() => onThings(() => setThings((n) => n + 1)), []);
  const [jumping, setJumping] = useState(false);
  const [barHeight, setBarHeight] = useState(0);
  const [plainBarHeight, setPlainBarHeight] = useState(0);
  // How many wide-video pages are showing under Discover (each asks for the plain bar while it shows).
  const [plainPages, setPlainPages] = useState(0);
  const plainBar = plainPages > 0;
  const setPlainBar = useCallback((on: boolean) => setPlainPages((n) => Math.max(0, n + (on ? 1 : -1))), []);
  // How many videos are playing on Discover's stage: the bar passes through only over a playing video.
  const [videoStages, setVideoStages] = useState(0);
  const setVideoOn = useCallback((on: boolean) => setVideoStages((n) => Math.max(0, n + (on ? 1 : -1))), []);
  // YuhFeedback (B26): one sheet for every screen, about the service in view; Alt+Shift+F on computers.
  const [feedbackOpen, setFeedbackOpen] = useState<FeedbackStart | null>(null);
  const [feedbackPrefill, setFeedbackPrefill] = useState<{ kind: string; words: string } | null>(null);
  const mini = useMini();
  const dots = useTabDots();
  // Which tabs' top screens show a large greeting in place of the bar's title (decision 11, 2026-12-08).
  const [titleHidden, setTitleHidden] = useState<Partial<Record<Tab, boolean>>>({});
  const titleSetters = useRef<Partial<Record<Tab, (hidden: boolean) => void>>>({});
  const titleSetter = (t: Tab) =>
    (titleSetters.current[t] ??= (hidden: boolean) => setTitleHidden((old) => (old[t] === hidden ? old : { ...old, [t]: hidden })));
  // While the photo editor is open, it is the whole screen: the tabs step aside so nothing behind it can be reached.
  const [editingPhoto, setEditingPhoto] = useState(false);
  const [editingVideo, setEditingVideo] = useState(false);
  const [starting, setStarting] = useState(false);
  const editing = editingPhoto || editingVideo;
  // Each open, sign-in or sign-up shows the Data Saver tip once (the Shell mounts on each of them).
  useEffect(() => appOpened(), []);
  const openJump = useCallback(() => setJumping(true), []);
  // What's this? (rule "screen-help"): the screen someone is on, said in a sentence, and read aloud when they ask.
  const [about, setAbout] = useState(false);
  const openAbout = useCallback(() => {
    setJumping(false);
    setAbout(true);
  }, []);
  const hereNow = state.stacks[state.tab][state.stacks[state.tab].length - 1]!;
  useJumpKeys(openJump, openAbout);
  const visited = useRef(new Set<Tab>([state.tab]));
  // YuhVids, the video viewer, is the immersive mood: the status bar and the browser's theme colour follow it (decision 15).
  const discoverTop = state.stacks.discover[state.stacks.discover.length - 1];
  const viewerOn = state.tab === 'discover' && discoverTop === 'tab.discover' && !notFound;
  const homeOn = state.tab === 'discover' && discoverTop === 'tab.home' && !notFound;
  // YuhHome's tiles slide away while scrolling down and come back on the way up (HOME).
  const [barAway, setBarAway] = useState(false);
  useEffect(() => {
    if (!homeOn) setBarAway(false);
  }, [homeOn]);
  const watching = viewerOn;
  useEffect(() => {
    setImmersive(watching);
    return () => setImmersive(false);
  }, [watching]);
  // Back inside the app replaces the address instead of adding one, so the browser's Back stays honest.
  const replaceNext = useRef(shared);
  visited.current.add(state.tab);

  // Keep the address bar in step with the screen (web).
  const here = current(state);
  // What was shown with an eye is hidden again on another screen (rule "show-hide").
  useEffect(() => hideShown, [here]);
  useEffect(() => stopSpeaking, [here]);
  // Page head: the browser tab says which screen this is (signed-in screens are never indexed).
  useEffect(() => {
    platform.setTitle(notFound ? `${w.t('notFound.title')} · YuhShi` : `${screenTitle(w, here)} · YuhShi`);
  }, [here, notFound, platform, w, hidden]);
  const address = addressOf(here);
  // Discreet mode: Safety and help leave no address behind (nothing in the browser's history), and Back still works.
  const unsaid = useRef<string | null>(null);
  useEffect(() => {
    if (notFound) return;
    if (prefs.discreet && !keepsPlace(here)) {
      if (platform.location.path() === screen(here).path) platform.location.replace('/settings');
      else if (unsaid.current !== here && !replaceNext.current) platform.location.push(platform.location.path() + platform.location.search());
      unsaid.current = here;
      replaceNext.current = false;
      return;
    }
    unsaid.current = null;
    if (platform.location.path() !== screen(here).path) {
      if (replaceNext.current) platform.location.replace(address);
      else platform.location.push(address);
    } else {
      // The same screen with another thing on it (the next YuhLesson), or one chosen since.
      const right = addressToPutRight(here, platform.location.search());
      if (right) platform.location.replace(right);
    }
    replaceNext.current = false;
  });

  // Keep the place for a short while (registers/navigation.v1.json "continue"; storage item yuh_last_place).
  useEffect(() => {
    if (notFound) return;
    if (keepsPlace(here)) platform.prefs.set('yuh_last_place', JSON.stringify({ path: address, at: Date.now() }));
    else platform.prefs.remove('yuh_last_place');
  }, [here, address, notFound, platform]);

  // The browser's Back and Forward.
  useEffect(
    () =>
      platform.location.onPop(() => {
        const path = platform.location.path();
        const link = sharedLink(path);
        if (link) {
          openShared(link);
          setNotFound(false);
          replaceNext.current = true;
          return setState((old) => ({ ...old }));
        }
        const s = screenForPath(path);
        if (!s?.tab) return setNotFound(true);
        setNotFound(false);
        // Another thing on a screen that is open already: that screen starts again with it.
        if (chooseFromAddress(s.id, platform.location.search())) setPopped((n) => n + 1);
        setState((old) => open({ ...old, tab: s.tab! }, s.id));
      }),
    [platform],
  );

  const nav: Navigate = {
    open: (id) => setState((old) => open(old, id)),
    back: () => {
      replaceNext.current = true;
      setState((old) => goBack(old) ?? old);
    },
    switchTo: (t) => {
      setNotFound(false);
      setState((old) => (old.tab === t ? old : { ...old, tab: t }));
    },
    search: () => setJumping(true),
    feedback: (start = 'suggest', prefill) => {
      setFeedbackPrefill(prefill ?? null);
      setFeedbackOpen(start);
    },
  };
  // "Hard to find something?" from any long menu's empty search opens YuhFeedback already filled in (menu-order).
  useEffect(() => {
    onHardToFind((_where, query) => nav.feedback('suggest', { kind: 'hard', words: w.t('menu.hardToFindWords', { query }) }));
    return () => onHardToFind(null);
  });
  useEffect(() => {
    if (RNPlatform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyF') {
        e.preventDefault();
        setFeedbackOpen('suggest');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const feedbackService = serviceFor(here);

  // RATING: Language Settings from the translation sheet.
  useEffect(() => {
    setLanguageSettingsOpener(() => setState((old) => open(old, 'settings.language')));
    return () => setLanguageSettingsOpener(null);
  }, []);

  // A set asked for anywhere (Keep ups, a country, YuhHome's rows) opens YuhVids on YuhHome's tab (HOME).
  useEffect(() => {
    onWatchOpen(() => {
      setNotFound(false);
      setState((old) => {
        const st = old.stacks.discover;
        if (st[st.length - 1] === 'tab.discover') return { ...old, tab: 'discover' };
        return open({ ...old, tab: 'discover' }, 'tab.discover');
      });
    });
    return () => onWatchOpen(null);
  }, []);

  // ＋ Create opened from elsewhere on a chosen mode.
  useEffect(() => {
    onCreateRequest((m) => {
      setPrefs({ cameraMode: m });
      setStarting(true);
    });
    return () => onCreateRequest(null);
  }, [setPrefs]);

  // "Set up in Security" from the Confirm it's you sheet.
  useEffect(() => {
    onConfirmSetUp(() => setState((old) => open(old, 'settings.security')));
    return () => onConfirmSetUp(null);
  }, []);

  // Android's back button: one step up the tab's history; at a tab home the system takes over.
  const onHardwareBack = useCallback(() => {
    const prev = goBack(state);
    if (!prev) return false;
    replaceNext.current = true;
    setState(prev);
    return true;
  }, [state]);
  useEffect(() => {
    if (RNPlatform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', onHardwareBack);
    return () => sub.remove();
  }, [onHardwareBack]);

  const chooseTab = (t: Tab) => {
    setNotFound(false);
    setState((old) => switchTab(old, t));
  };

  function frame(tab: Tab) {
    const stack = state.stacks[tab];
    const id = stack[stack.length - 1]!;
    const parentId = stack.length > 1 ? stack[stack.length - 2]! : null;
    const title = screenTitle(w, id);
    const backTo = parentId ? w.t('common.backTo', { screen: screenTitle(w, parentId) }) : null;
    const visible = tab === state.tab && !notFound;
    // YuhVids is the video viewer itself: full screen, its own top with Back to YuhHome, the Drops · Glints · YuhVista
    // switch and the search circle.
    if (id === 'tab.discover') {
      return (
        <View key={tab} style={{ flex: 1, display: visible ? 'flex' : 'none' }} aria-hidden={!visible} testID={visible ? `screen-${id}` : undefined}>
          <Suspense fallback={<LoadingScreen />}>
            <TabShown.Provider value={visible}><DiscoverHome nav={nav} active={visible} onBack={parentId ? nav.back : undefined} /></TabShown.Provider>
          </Suspense>
        </View>
      );
    }
    // YuhHome (HOME, owner 2026-12-19, LOCKED): its own top with the logo, Market, the bell and search.
    if (id === 'tab.home') {
      return (
        <View key={tab} style={{ flex: 1, display: visible ? 'flex' : 'none' }} aria-hidden={!visible} testID={visible ? `screen-${id}` : undefined}>
          <YuhHome nav={nav} active={visible} />
        </View>
      );
    }
    return (
      // Each tab keeps its top screen alive, so switching back restores scroll and choices.
      <View key={tab} style={{ flex: 1, display: visible ? 'flex' : 'none' }} aria-hidden={!visible} testID={visible ? `screen-${id}` : undefined}>
        <TopBar
          title={title}
          titleHidden={!!titleHidden[tab] && stack.length === 1}
          back={backTo ? { label: backTo, onPress: nav.back } : undefined}
          onSync={() => nav.open('settings.storage')}
          onQuickHide={() => setHidden(true)}
          onSearch={() => setJumping(true)}
          onAbout={openAbout}
          onNotifications={id === 'notifications' || id === 'settings.notifications' ? undefined : () => nav.open('notifications')}
          crumbs={stack.map((sid, i) => ({
            label: screenTitle(w, sid),
            ...(i < stack.length - 1
              ? {
                  onPress: () => {
                    replaceNext.current = true;
                    setState((old) => ({ ...old, stacks: { ...old.stacks, [tab]: stack.slice(0, i + 1) } }));
                  },
                }
              : {}),
          }))}
        />
        <ConnectionBannerSlot />
        <View style={{ flex: 1 }}>
          <LargeTitleContext.Provider value={titleSetter(tab)}>
            <TabShown.Provider value={visible}><Suspense key={visible ? popped : 0} fallback={<LoadingScreen />}>{body(id, nav)}</Suspense></TabShown.Provider>
          </LargeTitleContext.Provider>
        </View>
      </View>
    );
  }

  // The mini player (YouTube's): above the bottom bar on phones, floating at the bottom corner on wide screens.
  // The floating player shows over every screen while people browse, reply, shop or write; it moves clear of the
  // keyboard and writing bars by itself, and never shows over sign-in, money, PIN or security screens, the camera or the editor.
  const showMini = Boolean(mini) && !viewerOn && !editing && !starting && floatsOver(state.stacks[state.tab][state.stacks[state.tab].length - 1] ?? '');
  const miniPlayer = (
    <Suspense fallback={null}>
      <FloatingWindow
        // Clear of the bottom bar while it shows (never of the side rail, which is not at the foot).
        bottom={wide ? 0 : barHeight}
        onOpen={(kind, id) => {
          if (kind === 'yarns') {
            setMini(null);
            return openYarns({ one: id });
          }
          setState((old) => ({ ...old, tab: 'discover', stacks: { ...old.stacks, discover: ['tab.home', 'tab.discover'] } }));
        }}
      />
    </Suspense>
  );
  // On Discover's videos the bottom bar lies over the picture and passes through (owner, 2026-12-18).
  const overVideo = !wide && !plainBar && videoStages > 0 && viewerOn;
  // On YuhHome the tiles float over the page, which runs behind and between them (HOME).
  // Nothing pops up over filming, typing, a playing video or Search (registers/notice.v1.json popUps).
  useBusy('shell', Boolean(editing) || starting || typing || writing || jumping || (viewerOn && videoStages > 0));
  const floating = !wide && homeOn && !editing && !starting;
  // A call's floating window is drawn over the whole app, so it is told what sits at the foot now: whichever
  // bottom bar shows (none while typing, editing or starting, and never the side rail).
  const barGone = editing || starting || ((typing || writing) && !wide);
  const plainBarOn = !(barGone || overVideo || floating || (plainBar && !wide && viewerOn));
  const footNow = wide || barGone ? 0 : plainBarOn ? plainBarHeight : overVideo || floating ? barHeight : 0;
  useEffect(() => setFloatFoot(footNow), [footNow]);
  const pictureOk = floatsOver(state.stacks[state.tab][state.stacks[state.tab].length - 1] ?? '');
  useEffect(() => setFloatPictureOk(pictureOk), [pictureOk]);
  return (
    // Two moods (owner, 2026-12-08): Discover is immersive (the stage colour), every other tab is clean (the canvas).
    // The change between them is eased over 280 ms, instant with reduced motion.
    <View style={[{ flex: 1, flexDirection: wide ? 'row' : 'column-reverse', backgroundColor: viewerOn ? cinema.background : colors.background.canvas }, moodStyle(reducedMotion)]}>
      {editing || starting || ((typing || writing) && !wide) || overVideo || floating || (plainBar && !wide && viewerOn) ? null : <TabBar tabs={TABS} active={state.tab} onChoose={chooseTab} onAll={() => setJumping(true)} onCreate={() => setStarting(true)} dots={dots} onHeight={setPlainBarHeight} />}
      {/* The mini player sits right above the bottom bar on every other tab and screen (YouTube's). */}
      <BarPlain.Provider value={setPlainBar}>
      <BarVideo.Provider value={setVideoOn}>
      <BarOverVideo.Provider value={overVideo && !editing && !starting ? barHeight : 0}>
      <HomeBar.Provider value={{ room: floating ? barHeight : 0, setAway: setBarAway }}>
      <View style={{ flex: 1 }} accessibilityRole="main" role="main">
        {/* While Search is open, the screens under it are hidden from screen readers. */}
        <View style={{ flex: 1 }} aria-hidden={jumping || undefined}>
          {notFound ? <NotFound onHome={() => chooseTab('discover')} onBack={() => { setNotFound(false); }} /> : null}
          {TABS.filter((t) => visited.current.has(t)).map(frame)}
        </View>
        <FeedbackSheet
          open={feedbackOpen !== null}
          start={feedbackOpen ?? 'suggest'}
          prefill={feedbackPrefill}
          onClose={() => setFeedbackOpen(null)}
          service={feedbackService}
          serviceName={FB.services.find((x) => x.id === feedbackService)?.name ?? 'YuhShi'}
          screen={here}
          onHelp={(words) => {
            setFeedbackOpen(null);
            const service = supportServiceFor(feedbackService);
            writeToSupport(nav, { ...(service ? { service, area: 'broken' } : {}), ...(words ? { words } : {}) });
          }}
          onReport={() => {
            setFeedbackOpen(null);
            nav.open('settings.safety.report');
          }}
        />
        {/* Keep up settings (LOCKED under RATING): one sheet for every "Keeping up", and the line after a new Keep up. */}
        <KeepUpSettingsHost />
        {/* A YuhGo coming in: asked about while the app is open, answered or declined in one sheet. */}
        <IncomingCalls nav={nav} />
        <PubHost />
        {/* Every YuhYarn plays in its own story player, over the app (rule "yarn-player"). */}
        <YarnHost nav={nav} />
        {/* The one checkout and YuhCart's door, for every screen (rule "one-checkout"). */}
        <BringHost nav={nav} />
        <CheckoutHost nav={nav} />
        {/* Who invited someone who has just joined: asked once. */}
        <InviteHost />
        {/* YuhShi, or YuhShi Lite, on this device: offered when it is its turn, always in Settings (NOTICE). */}
        {/* A decision about something this person did or shared: opens once by itself, before anything else that waits. */}
        <ViolationHost nav={nav} />
        <InstallHost nav={nav} />
        {/* A video, YuhYarn, person or list opened from a link. */}
        <SharedLinkHost />
        {/* Recording a YuhDuet beside someone's video. */}
        <DuetHost />
        {/* What YuhCheck says before an address leaves YuhShi (L38). */}
        <LeavingHost />
        {jumping ? (
          <JumpTo
            titles={TITLE_KEYS}
            about={screenTitle(w, hereNow)}
            onAbout={openAbout}
            onClose={() => setJumping(false)}
            onCountry={(c) => {
              setJumping(false);
              setNotFound(false);
              requestWatch({ kind: 'country', country: c });
            }}
            onGo={(to) => {
              // YuhKin is a list of groups first: its own screen is one group (rule "all-of-yuhshi").
              const id = to === 'discover.kin' ? 'discover.interests' : to;
              setJumping(false);
              setNotFound(false);
              const s = screen(id);
              if (s.tab) setState((old) => open({ ...old, tab: s.tab! }, id));
            }}
          />
        ) : null}
        <ReadingBar screenId={hereNow} bottom={overVideo || floating ? barHeight : 0} />
      </View>
      {editing || starting || ((typing || writing) && !wide) || !overVideo ? null : <TabBar tabs={TABS} active={state.tab} onChoose={chooseTab} onAll={() => setJumping(true)} onCreate={() => setStarting(true)} dots={dots} overVideo onHeight={setBarHeight} />}
      {floating && !((typing || writing) && !wide) ? <TabBar tabs={TABS} active={state.tab} onChoose={chooseTab} onAll={() => setJumping(true)} onCreate={() => setStarting(true)} dots={dots} floating away={barAway} onHeight={setBarHeight} /> : null}
      </HomeBar.Provider>
      </BarOverVideo.Provider>
      </BarVideo.Provider>
      </BarPlain.Provider>
      {/* The photo and video editors cover the whole app, tab bar included, until Done or Cancel. */}
      {/* ＋ Create: the camera over the whole app, tab bar included (owner, 2026-12-09). */}
      <Create
        open={starting}
        onClose={() => setStarting(false)}
        onOpenScreen={(id) => {
          setNotFound(false);
          const s = screen(id);
          if (s.tab) setState((old) => open({ ...old, tab: s.tab! }, id));
        }}
      />
      <AboutScreen id={hereNow} title={screenTitle(w, hereNow)} open={about} onClose={() => setAbout(false)} />
      <EditorHost onOpen={setEditingPhoto} />
      <VideoEditorHost onOpen={setEditingVideo} />
      {showMini ? miniPlayer : null}
    </View>
  );
}

function LoadingScreen() {
  const { w } = useApp();
  return <Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} />;
}

function ConnectionBannerSlot() {
  const { snap } = useApp();
  if (snap.connection === 'online') return null;
  return (
    <View style={{ paddingTop: space.md }}>
      <Padded>
        <ConnectionBanner />
      </Padded>
    </View>
  );
}
