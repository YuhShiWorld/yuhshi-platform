/**
 * What Search finds beside screens and countries: people, videos and apps (build session M1). A person opens their
 * sheet (never a message), a video plays, an app opens its page. Blocked people never show, either way, and nothing
 * says so. No counts and no "popular": the one search rule decides the order (rule "search").
 */
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { iconSize, radius, space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, handleText, Icon, Row, Skeleton, Text, threadHue, useTheme, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import type { WordKey } from '@yuhshi/i18n';
import { menuSort } from '@yuhshi/registers/menu-order';
import { openSite } from '../blog-link';
import { openEvent } from '../event-bus';
import { openExperience } from '../explore-bus';
import { openCourse, openLesson } from '../learn-bus';
import { openListing } from '../market';
import { openShop } from '../shop';
import { openService } from '../work';
import type { Found, FoundPerson, FoundVideo, ThingKind } from '../search';
import type { Navigate } from '../screens/Shell';
import { openApp } from '../store';
import { requestWatch } from '../viewer-bus';
import { AdSlot } from './AdSlot';
import { Padded } from './Chrome';
import { PersonSheet } from './Mentions';
import { StillImage } from './Still';
import { AppIcon } from './StoreParts';

/** What the services offer, each opened on its own page. Under their own names, A–Z. */
const THINGS: ReadonlyArray<{ kind: ThingKind; title: WordKey; icon: IconName; open: (nav: Navigate, id: string, lang: string) => void }> = [
  { kind: 'course', title: 'search.course', icon: 'yuh-courses', open: openCourse },
  { kind: 'event', title: 'world.section.events', icon: 'events', open: openEvent },
  { kind: 'experience', title: 'explore.title', icon: 'yuh-explore', open: openExperience },
  { kind: 'item', title: 'search.item', icon: 'market', open: openListing },
  { kind: 'kin', title: 'search.kin', icon: 'yuh-kin', open: (nav, id) => void import('../screens/Kin').then((m) => m.openKin(nav, id)) },
  // YuhBlog's posts are read on yuhshi.com, in the reader's language.
  { kind: 'post', title: 'search.post', icon: 'yuh-blog', open: (_nav, slug, lang) => openSite(lang, `/blog/${encodeURIComponent(slug)}`) },
  { kind: 'service', title: 'search.service', icon: 'services', open: openService },
  { kind: 'shop', title: 'search.shop', icon: 'market', open: openShop },
  { kind: 'space', title: 'world.section.space', icon: 'yuh-space', open: (nav, id) => void import('../screens/Spaces').then((m) => m.openSpace(nav, id)) },
];
/** Shown of each kind until "Show more". */
const FIRST = 5;
const FACE = 40;

function Kind<T>({ id, title, all, more = false, row }: { id: 'people' | 'videos' | 'apps' | ThingKind; title: string; all: T[]; more?: boolean; row: (x: T) => ReactNode }) {
  const { w } = useApp();
  const [open, setOpen] = useState(false);
  if (!all.length) return null;
  return (
    <View accessibilityRole="list" testID={`search-${id}`}>
      <Padded><Text variant="label.control" tone="secondary" accessibilityRole="header">{title}</Text></Padded>
      {(open ? all : all.slice(0, FIRST)).map(row)}
      {!open && all.length > FIRST ? (
        <Padded><View style={{ alignItems: 'flex-start', paddingTop: space.sm }}><Button size="sm" variant="secondary" label={id === 'people' || id === 'videos' || id === 'apps' ? w.t(`search.more.${id}`) : w.t('search.moreOf', { what: title })} onPress={() => setOpen(true)} testID={`search-more-${id}`} /></View></Padded>
      ) : null}
      {open && more ? <Padded><Text variant="body.secondary" tone="secondary" style={{ paddingTop: space.sm }}>{w.t('search.typeMore')}</Text></Padded> : null}
    </View>
  );
}

export function SearchResults({ found, onGo, onClose, again }: { found: Found; onGo: (id: string) => void; onClose: () => void; again: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [person, setPerson] = useState<string | null>(null);
  // Search closes when a screen opens; the shell does it for `onGo`, and here for a video.
  const nav = { open: onGo } as unknown as Navigate;
  const play = (v: FoundVideo) => {
    if (v.format === 'lessons') return openLesson(nav, v.id);
    onClose();
    requestWatch({ kind: 'video', id: v.id });
  };
  const none = found.state === 'looking' && !found.people.length && !found.videos.length && !found.apps.length && !found.things.length;
  // The waiting shape only when the answer takes a moment, so quick answers never flash.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!none) return setSlow(false);
    const t = setTimeout(() => setSlow(true), 500);
    return () => clearTimeout(t);
  }, [none]);
  const name = (p: FoundPerson) => p.displayName ?? handleText(p.username!);
  const about = (v: FoundVideo) => [v.format === 'lessons' ? w.t('search.lesson') : null, v.by, v.country ? w.country(v.country) : null].filter(Boolean).join(' · ');
  return (
    <View style={{ gap: space.md, paddingBottom: space.md }} aria-live="polite" testID="search-found">
      {found.state === 'offline' || found.state === 'slow' ? (
        <Padded><Banner tone="info" icon={found.state === 'slow' ? 'pending' : 'offline'} message={w.t(found.state === 'slow' ? 'search.tooQuick' : 'search.needsConnection')} action={{ label: w.t('common.tryAgain'), onPress: again }} testID={`search-${found.state}`} /></Padded>
      ) : null}
      {/* One ad at most, chosen by the words typed just now, which aren't kept (YuhAds). */}
      <Padded><AdSlot nav={nav} place="search" query={found.words} /></Padded>
      {slow ? <View accessible accessibilityLabel={w.t('search.looking')}><Skeleton shape="list" rows={3} /></View> : null}
      <Kind id="people" title={w.t('search.people')} all={found.people} more={found.more.people} row={(p) => (
        <Row key={p.userId} leading={<Avatar name={name(p)} size={FACE} hue={threadHue(p.userId)} />} title={p.nameScript ? `${name(p)} · ⁨${p.nameScript}⁩` : name(p)} match={found.words.replace(/^@/, '')}
          detail={[p.displayName && p.username ? handleText(p.username) : null, p.country ? w.country(p.country) : null, p.keepingUp ? w.t('video.rail.keeping') : null].filter(Boolean).join(' · ')}
          onPress={() => p.username && setPerson(p.username)} testID={`search-person-${p.userId}`} />
      )} />
      <Kind id="videos" title={w.t('search.videos')} all={found.videos} more={found.more.videos} row={(v) => (
        <Row key={v.id} leading={<View style={{ width: FACE * 1.4, height: FACE, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.background.secondary, alignItems: 'center', justifyContent: 'center' }}><Icon name="video" size={iconSize.sm} color={colors.text.muted} /><StillImage id={v.id} cover thumb /></View>}
          title={v.title ?? v.topic ?? (v.hashtags[0] ? `#${v.hashtags[0]}` : w.t('search.video'))} match={found.words.replace(/^#/, '')} detail={about(v)} onPress={() => play(v)} testID={`search-video-${v.id}`} />
      )} />
      <Kind id="apps" title={w.t('search.apps')} all={found.apps} row={(a) => (
        <Row key={a.id} leading={<AppIcon app={a} size={FACE} />} title={a.name} match={found.words} detail={a.line} onPress={() => openApp(nav, a.id)} testID={`search-app-${a.id}`} />
      )} />
      {menuSort(THINGS, (t) => w.t(t.title), w.lang).map((t) => (
        <Kind key={t.kind} id={t.kind} title={w.t(t.title)} all={found.things.filter((x) => x.kind === t.kind)} more={found.more.things?.includes(t.kind)} row={(x) => (
          <Row key={x.id} icon={t.icon} title={x.name} match={found.words} detail={[x.by, x.place ? w.country(x.place) : null, x.at ? w.date(x.at) : null].filter(Boolean).join(' · ') || undefined} onPress={() => t.open(nav, x.id, w.lang)} testID={`search-${t.kind}-${x.id}`} />
        )} />
      ))}
      {person ? <PersonSheet username={person} onClose={() => setPerson(null)} /> : null}
    </View>
  );
}
