/**
 * What a notice from your Keep ups holds (build session M1; Keep up settings, LOCKED): by person, oldest first, only
 * what you may still see. Play all plays the videos as one set. "Change what you hear" says why it came and opens that
 * person's Keep up settings. No counts anywhere.
 */
import { PersonDoor } from '../components/PersonDoor';
import { online } from '../needs';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { iconSize, radius, space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, EmptyState, handleText, Icon, Row, Skeleton, Text, threadHue, useTheme } from '@yuhshi/ui';
import { Padded, Page, Section } from '../components/Chrome';
import { openKeepUpSettings } from '../components/KeepUp';
import { KeptRoundUp, useKeptRoundUp } from '../components/KeptRoundUp';
import { StillImage } from '../components/Still';
import { useApp } from '../context';
import { openCourse, openLesson } from '../learn-bus';
import { openListing } from '../market';
import { chosenNews, KEPT } from '../push-open';
import { openThing, THING_ICONS, thingName, type Thing as More } from '../things';
import { requestWatch } from '../viewer-bus';
import { openYarns } from '../yarns';
import { openEvent } from './Events';
import type { Navigate } from './Shell';

type Thing = { what: 'video' | 'event' | 'listing' | 'list' | 'course' | 'missed'; id: string; format: string; title: string | null; wide: boolean; startsAt: string | null };
type Group = { person: { userId: string; displayName: string | null; username: string | null } | null; things: Thing[] };
type Item = { id: string } & Record<string, unknown>;

export function KeepUpNews({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [more, setMore] = useState<(More & { kinds: string[] })[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const kept = useKeptRoundUp();
  const id = chosenNews();
  const load = useCallback(async () => {
    setProblem(null);
    if (!id) return setGroups([]);
    if (id === KEPT) return setProblem(w.t('notifications.needsConnection'));
    const r = await session.api.get<{ groups: Group[]; things?: (More & { kinds: string[] })[] }>(`/v1/me/keep-up-news/${encodeURIComponent(id)}`);
    if (r.ok) {
      setGroups(r.data.groups);
      setMore(r.data.things ?? []);
    }
    else if (r.code === 'notFound') setGroups([]);
    else setProblem(w.t('notifications.needsConnection'));
  }, [session, id, w]);
  useEffect(() => void load(), [load]);
  const videos = (groups ?? []).flatMap((g) => g.things).filter((t) => t.format === 'glints' || t.format === 'sagas');
  const play = async () => {
    setBusy(true);
    const got = await Promise.all(videos.slice(0, 20).map((v) => session.api.get<{ set: { items: Item[] } }>(`/v1/videos/sets?kind=one&video=${encodeURIComponent(v.id)}`)));
    setBusy(false);
    const items = got.flatMap((r) => (r.ok ? r.data.set.items : []));
    if (items.length) requestWatch({ kind: 'play', items, at: 0, side: videos[0]!.wide ? 'watch' : 'glints' });
    else setProblem(w.t('push.failed'));
  };
  const open = (g: Group, t: Thing) => {
    if (t.what === 'event') return openEvent(nav, t.id);
    if (t.what === 'list') return g.person ? requestWatch({ kind: 'list', userId: g.person.userId, list: t.id }) : undefined;
    if (t.what === 'course') return openCourse(nav, t.id);
    if (t.what === 'listing') return openListing(nav, t.id);
    if (t.format === 'yarns') return openYarns({ one: t.id });
    if (t.format === 'lessons') return openLesson(nav, t.id);
    requestWatch({ kind: 'video', id: t.id });
  };
  if (problem && !groups && kept.length) return <Page testID="keep-up-news"><KeptRoundUp items={kept} /></Page>;
  if (problem && !groups) return <Page testID="keep-up-news"><Padded><Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="news-offline" /></Padded></Page>;
  if (!groups) return <Page testID="keep-up-news"><Section><Skeleton shape="list" rows={4} /></Section></Page>;
  if (!groups.length && !more.length) return <Page testID="keep-up-news"><EmptyState kind="all-done" icon="notifications" title={w.t('notifications.allRead')} body={w.t('news.none')} testID="news-none" /></Page>;
  return (
    <Page testID="keep-up-news">
      {videos.length > 1 ? <Padded><View style={{ alignItems: 'flex-start' }}><Button size="sm" icon="play" label={w.t('news.play')} loading={busy} needs={[online(w, snap.connection === 'offline')]} onPress={() => void play()} testID="news-play" /></View></Padded> : null}
      {problem ? <Padded><Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite">{problem}</Text></Padded> : null}
      {groups.map((g) => {
        const p = g.person;
        const name = p?.displayName ?? (p?.username ? handleText(p.username) : w.t('video.someone'));
        return (
          <Section key={p?.userId ?? 'someone'}>
            <Row leading={<PersonDoor person={p} inside><Avatar name={name} size={40} hue={threadHue(p?.userId)} /></PersonDoor>} title={name} detail={w.t('news.change', { name })} onPress={() => p && openKeepUpSettings({ target: 'person', targetId: p.userId, name, hide: () => void load(), restore: () => void load() })} testID={`news-person-${p?.userId}`} />
            {g.things.map((t) => (
              <Row
                key={t.id}
                leading={t.what === 'video' ? (
                  <View style={{ width: 56, height: 40, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.background.secondary, alignItems: 'center', justifyContent: 'center' }}><Icon name="video" size={iconSize.sm} color={colors.text.muted} /><StillImage id={t.id} cover thumb /></View>
                ) : <Icon name={t.what === 'event' ? 'events' : t.what === 'list' ? 'timer' : t.what === 'course' ? 'learn' : t.what === 'missed' ? 'live' : 'market'} size={iconSize.md} color={colors.text.secondary} />}
                title={t.title ?? (t.what === 'missed' ? w.t('news.missedTitle') : t.what === 'list' ? w.t('lists.favourites') : w.t(`video.kind.${t.format}` as WordKey))}
                detail={t.what === 'event' ? w.t('news.event', { when: w.date(t.startsAt!, { dateStyle: 'medium', timeStyle: 'short' }) }) : t.what === 'course' ? w.t('news.course') : t.what === 'missed' ? w.t('news.missed', { when: w.date(t.startsAt!, { dateStyle: 'medium', timeStyle: 'short' }) }) : t.what === 'list' ? w.t('news.list') : t.what === 'listing' ? w.t('news.listing') : t.title ? w.t(`video.kind.${t.format}` as WordKey) : undefined}
                // A Live that has ended is told, and there is nothing to open: only its host has a recording.
                onPress={t.what === 'missed' ? undefined : () => open(g, t)}
                testID={`news-${t.id}`}
              />
            ))}
          </Section>
        );
      })}
      {/* More than people: one line for each with the kinds of new things in it, never how many. */}
      {more.length ? (
        <Section title={w.t('things.title')}>
          {more.map((t) => (
            <Row key={`${t.target}:${t.id}`} icon={THING_ICONS[t.target]} title={thingName(w, t)} detail={t.kinds.map((k) => w.t(`keepUpSettings.kind.${k}` as WordKey)).join(' · ')} onPress={() => openThing(t)} testID={`news-thing-${t.target}`} />
          ))}
        </Section>
      ) : null}
    </Page>
  );
}
