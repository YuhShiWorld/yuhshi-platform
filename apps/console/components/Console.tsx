'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { call, gateFor, type Gate } from '../lib/api';
import type { Connector } from '../lib/model';
import { SignIn } from './SignIn';
import { PartnersView } from './PartnersView';
import { CountryView } from './CountryView';
import { SafetyView } from './SafetyView';
import { CasesView } from './CasesView';
import { VideosView } from './VideosView';
import { SpotlightView } from './SpotlightView';
import { TranslationView } from './TranslationView';
import { KinView } from './KinView';
import { GiftsView } from './GiftsView';
import { menuSort } from '@yuhshi/registers/menu-order';
import { BlogView } from './BlogView';
import { RightsView } from './RightsView';
import { FeedbackView } from './FeedbackView';
import { Brand } from './Brand';
import { laneTabs, type LaneTab } from './lanes/index';

type Phase = 'loading' | Gate | 'ready';
type Tab = 'partners' | 'country' | 'reports' | 'appeals' | 'videos' | 'cases' | 'legal' | 'spotlight' | 'kin' | 'gifts' | 'blog' | 'feedback' | 'translation' | 'rights' | LaneTab['id'];
export type Role = 'connections' | 'safety' | 'legal' | 'content' | 'blog' | 'feedback' | 'support' | 'translation' | 'culture' | 'control' | 'maintenance';

const ALL_TABS: Array<{ id: Tab; label: string; role: Role; area: string }> = [
  { id: 'reports', label: 'Reports', role: 'safety', area: 'Safety' },
  { id: 'appeals', label: 'Appeals', role: 'safety', area: 'Safety' },
  { id: 'videos', label: 'Videos', role: 'safety', area: 'Safety' },
  { id: 'cases', label: 'Cases', role: 'safety', area: 'Safety' },
  { id: 'gifts', label: 'Held gifts', role: 'safety', area: 'Safety' },
  { id: 'legal', label: 'Legal', role: 'legal', area: 'Legal' },
  { id: 'rights', label: 'Rights registry', role: 'legal', area: 'Legal' },
  { id: 'partners', label: 'Partners', role: 'connections', area: 'Connections' },
  { id: 'country', label: 'By country', role: 'connections', area: 'Connections' },
  { id: 'spotlight', label: 'YuhSpotlight', role: 'content', area: 'Content' },
  { id: 'kin', label: 'YuhKin', role: 'content', area: 'Content' },
  { id: 'blog', label: 'YuhBlog', role: 'blog', area: 'Content' },
  { id: 'feedback', label: 'YuhFeedback', role: 'feedback', area: 'Feedback' },
  { id: 'translation', label: 'Translation ratings', role: 'translation', area: 'Languages' },
  // The build sessions' own tabs (components/lanes).
  ...laneTabs,
];
/** The tab the address names (…/staff#reports), so a refresh, a kept link and the browser's Back stay where the work was. */
const tabInAddress = (): Tab | null => ALL_TABS.find((t) => `#${t.id}` === window.location.hash)?.id ?? null;
/** Where someone starts: the first of these their roles open, so nobody lands on a tab they may not see. */
const FIRST: Role[] = ['safety', 'legal', 'support', 'blog', 'feedback', 'content', 'translation', 'control', 'maintenance'];

/**
 * The private side (L21): staff paste keys once, test, switch countries on and go live with a second
 * staff member's approval. Everything comes from the API; nothing is kept on this device.
 */
export function Console() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [gateMessage, setGateMessage] = useState('');
  const [showWaiting, setShowWaiting] = useState(false);
  const [me, setMe] = useState('');
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [tab, setTab] = useState<Tab>('partners');
  const [partnersProblem, setPartnersProblem] = useState<string | null>(null);
  const go = useCallback((id: Tab) => {
    setTab(id);
    if (window.location.hash !== `#${id}`) window.history.pushState(null, '', `#${id}`);
  }, []);
  // Menu order (owner, 2026-12-18, LOCKED): the areas keep their order (Safety first); tabs inside each area are A–Z.
  const areas = [...new Set(ALL_TABS.map((t) => t.area))];
  const TABS = menuSort(ALL_TABS.filter((t) => roles.includes(t.role)), (t) => t.label, 'en').sort((a, b) => areas.indexOf(a.area) - areas.indexOf(b.area));
  const [openId, setOpenId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setPhase('loading');
    // Ask where the person stands first: it always answers, so signed-out visits show no errors.
    const who = await call<{ signedIn: boolean; staff: boolean; passkey: boolean; roles?: Role[] }>('GET', '/internal/v1/whoami');
    if (who.ok && (!who.signedIn || !who.staff || !who.passkey)) {
      setGateMessage('');
      setPhase(!who.signedIn ? 'signed-out' : !who.staff ? 'not-staff' : 'needs-passkey');
      return false;
    }
    const mine = who.ok ? (who.roles ?? ['connections']) : ['connections'];
    setRoles(mine as Role[]);
    const asked = tabInAddress();
    const may = asked && ALL_TABS.some((t) => t.id === asked && mine.includes(t.role));
    if (may && !quiet) setTab(asked);
    // Safety-only reviewers never load partner data they may not see.
    if (!mine.includes('connections')) {
      // The first tab they may open, whichever role they have.
      if (!may || quiet) setTab((t) => (ALL_TABS.some((x) => x.id === t && mine.includes(x.role)) ? t : (FIRST.map((r) => ALL_TABS.find((x) => x.role === r && mine.includes(r))?.id).find(Boolean) ?? t)));
      setPhase('ready');
      return true;
    }
    const res = await call<{ me: string; connectors: Connector[] }>('GET', '/internal/v1/connections');
    if (res.ok) {
      setMe(res.me);
      setConnectors(res.connectors);
      setPartnersProblem(null);
      setPhase('ready');
      return true;
    }
    if (quiet && res.code === 'offline') {
      setAnnouncement(res.message);
      return false;
    }
    // Partner data that can't be read never closes the rest of the Console: urgent reports still have to be answered.
    if (who.ok && mine.length > 1 && gateFor(res.status, res.code) === 'error') {
      setPartnersProblem(res.message);
      setPhase('ready');
      return false;
    }
    setGateMessage(res.message);
    setPhase(gateFor(res.status, res.code));
    return false;
  }, []);

  // The browser's Back and Forward, between tabs.
  useEffect(() => {
    const moved = () => {
      const id = tabInAddress();
      if (id && ALL_TABS.some((t) => t.id === id && roles.includes(t.role))) setTab(id);
    };
    window.addEventListener('popstate', moved);
    return () => window.removeEventListener('popstate', moved);
  }, [roles]);

  useEffect(() => {
    void load();
    const back = () => void load(true);
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [load]);

  // "Loading" only appears after 300 ms, so quick answers never flash (Placeholder Framework).
  useEffect(() => {
    if (phase !== 'loading') return setShowWaiting(false);
    const t = setTimeout(() => setShowWaiting(true), 300);
    return () => clearTimeout(t);
  }, [phase]);

  const signOut = async () => {
    const res = await call('POST', '/v1/auth/signout');
    if (!res.ok && res.code === 'offline') return setAnnouncement(res.message);
    setConnectors([]);
    setGateMessage('');
    window.history.replaceState(null, '', window.location.pathname);
    setPhase('signed-out');
  };

  const openPartner = (id: string) => {
    setOpenId(id);
    go('partners');
  };

  const onTabKey = (e: React.KeyboardEvent, index: number) => {
    const dir = document.documentElement.dir === 'rtl' ? -1 : 1;
    let next = index;
    if (e.key === 'ArrowRight') next = (index + dir + TABS.length) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (index - dir + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    else return;
    e.preventDefault();
    go(TABS[next]!.id);
    tabRefs.current[next]?.focus();
  };

  if (phase === 'loading') {
    return (
      <main className="gate" aria-busy="true">
        <p role="status" className="muted">
          {showWaiting ? 'Loading' : ''}
        </p>
      </main>
    );
  }
  const lane = laneTabs.find((t) => t.id === tab);
  if (phase !== 'ready') return <SignIn gate={phase} message={gateMessage} onSignedIn={() => void load()} onRetry={() => void load()} />;

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="bar" data-part="top-bar">
        <Brand area={ALL_TABS.find((t) => t.id === tab)?.area ?? 'Console'} />
        <button type="button" className="button quiet" onClick={() => void signOut()}>
          Sign out
        </button>
      </header>
      <nav className="tabs" role="tablist" aria-label="Staff views">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="main"
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => go(t.id)}
            onKeyDown={(e) => onTabKey(e, i)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main id="main" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={-1}>
        <p className="live" role="status" aria-live="polite">
          {announcement}
        </p>
        {lane ? (
          lane.show(setAnnouncement)
        ) : partnersProblem && (tab === 'partners' || tab === 'country') ? (
          <div className="message attention" role="alert">
            <p>{partnersProblem}</p>
            <button type="button" className="button secondary" onClick={() => void load(true)}>Try again</button>
          </div>
        ) : tab === 'partners' ? (
          <PartnersView connectors={connectors} me={me} openId={openId} onOpened={() => setOpenId(null)} refresh={() => load(true)} announce={setAnnouncement} />
        ) : tab === 'country' ? (
          <CountryView onOpenPartner={openPartner} />
        ) : tab === 'spotlight' ? (
          <SpotlightView announce={setAnnouncement} />
        ) : tab === 'translation' ? (
          <TranslationView announce={setAnnouncement} />
        ) : tab === 'kin' ? (
          <KinView announce={setAnnouncement} />
        ) : tab === 'blog' ? (
          <BlogView announce={setAnnouncement} />
        ) : tab === 'rights' ? (
          <RightsView announce={setAnnouncement} />
        ) : tab === 'feedback' ? (
          <FeedbackView announce={setAnnouncement} />
        ) : tab === 'gifts' ? (
          <GiftsView announce={setAnnouncement} />
        ) : tab === 'videos' ? (
          <VideosView announce={setAnnouncement} />
        ) : (
          tab === 'cases' || tab === 'legal' ? <CasesView key={tab} role={tab === 'legal' ? 'legal' : 'safety'} announce={setAnnouncement} /> : <SafetyView key={tab} view={tab as 'reports' | 'appeals'} announce={setAnnouncement} />
        )}
      </main>
    </>
  );
}
