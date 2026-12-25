/**
 * YuhHome's families full screen (HOME, owner 2026-12-19, LOCKED): YuhLive, YuhSave and YuhLessons. The video families
 * (YuhDrops, YuhGlints, YuhVista) open in YuhVids. Chips at the top move between all six families.
 */
import { CouldntLoad } from '../components/CouldntLoad';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView } from 'react-native';
import { borderWidth, neutral, parts, space, touchTarget } from '@yuhshi/tokens';
import { Banner, EmptyState, Row, Skeleton, Text, pressStyle, useReducedMotion, useSpacing, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import { ListsSection } from '../components/Lists';
import { requestWatch } from '../viewer-bus';
import { watchPub, type PubLive } from '../calls/pub';
import { Downloaded } from './Discover';
import { eventWhen, openEvent } from './Events';
import { LearnHome } from './Learn';
import type { Navigate } from './Shell';

type Fam = 'live' | 'drops' | 'glints' | 'vista' | 'save' | 'lessons';
const FAMS: ReadonlyArray<{ id: Fam; name: string }> = [
  { id: 'live', name: 'YuhLive' },
  { id: 'drops', name: 'YuhDrops' },
  { id: 'glints', name: 'YuhGlints' },
  { id: 'vista', name: 'YuhVista' },
  { id: 'save', name: 'YuhSave' },
  { id: 'lessons', name: 'YuhLessons' },
];

/** The families as chips: the one in view is chosen; the video families open YuhVids on their side. */
export function FamilyChips({ nav, here }: { nav: Navigate; here: Fam }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const reduced = useReducedMotion();
  const go = (f: Fam) => {
    if (f === here) return;
    if (f === 'live') nav.open('home.live');
    else if (f === 'save') nav.open('home.save');
    else if (f === 'lessons') nav.open('home.lessons');
    else requestWatch({ kind: 'side', side: f === 'vista' ? 'watch' : f });
  };
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" accessibilityLabel={w.t('home.families')} contentContainerStyle={{ paddingHorizontal: edge, paddingVertical: space.sm, gap: space.xs }} {...({ dataSet: { part: 'scroll-row' } } as object)} testID="family-chips">
      {FAMS.map((f) => {
        const on = f.id === here;
        return (
          <Pressable
            key={f.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            onPress={() => go(f.id)}
            style={({ pressed }) => [{ minHeight: touchTarget.min - space.xs, paddingHorizontal: parts.chip.paddingInline + space.xs, borderRadius: parts.chip.radius, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.brand.fill : colors.background.card, borderWidth: borderWidth.hairline, borderColor: on ? colors.brand.fill : colors.border.subtle }, pressStyle(pressed, reduced)]}
            testID={`family-${f.id}`}
          >
            <Text variant={parts.chip.label} color={on ? neutral.white : colors.text.primary} style={{ fontWeight: '600' }}>{f.name}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

type EventView = { id: string; title: string; startsAt: string; live: boolean; ended: boolean; cancelled: boolean; youAreGoing: boolean; host: { displayName: string | null; username: string | null } | null };

/** YuhLive: who is live now (YuhPubs, open YuhEvents), then the YuhEvents still to come. No viewer numbers (rule 31). */
export function LiveFamily({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [pubs, setPubs] = useState<PubLive[] | null>(null);
  const [events, setEvents] = useState<EventView[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let alive = true;
    setProblem(null);
    void Promise.all([session.api.get<{ live: PubLive[] }>('/v1/pub/live'), session.api.get<{ events: EventView[] }>('/v1/events')]).then(([p, e]) => {
      if (!alive) return;
      // The one that came still shows; "nobody is live" is only said when both answered.
      setPubs(p.ok ? p.data.live : []);
      setEvents(e.ok ? e.data.events.filter((x) => !x.cancelled && !x.ended) : []);
      if (!p.ok || !e.ok) setProblem((!p.ok && p.kind === 'offline') || (!e.ok && e.kind === 'offline') ? w.t('video.needsConnection') : w.t('home.couldntLoad'));
    });
    return () => {
      alive = false;
    };
  }, [session, w, round]);
  const now = (events ?? []).filter((e) => e.live);
  const later = (events ?? []).filter((e) => !e.live);
  const who = (h: { displayName: string | null; username: string | null } | null) => h?.displayName ?? (h?.username ? `@${h.username}` : w.t('video.someone'));
  return (
    <Page testID="screen-home.live">
      <FamilyChips nav={nav} here="live" />
      <Padded>
        <Text variant="body.secondary" tone="secondary" style={{ fontWeight: '600' }}>{w.t('home.liveAbout')}</Text>
      </Padded>
      {problem ? (
        <Padded>
          <CouldntLoad onRetry={() => setRound((n) => n + 1)} message={problem} testID="live-problem" />
        </Padded>
      ) : null}
      {pubs === null || events === null ? (
        <Padded>
          <Skeleton shape="list" rows={3} />
        </Padded>
      ) : problem && !pubs.length && !events.length ? null : !pubs.length && !events.length ? (
        <EmptyState kind="first-use" icon="live" title={w.t('home.liveNone')} body={w.t('home.liveNoneBody')} action={{ label: w.t('world.section.events'), onPress: () => nav.open('world.events') }} testID="live-none" />
      ) : (
        <>
          {pubs.length || now.length ? (
            <Section title={w.t('home.liveNow')}>
              {pubs.map((p) => (
                <Row key={p.id} icon="live" title={p.title ?? who(p.host)} detail={`YuhPub · ${who(p.host)}`} onPress={() => watchPub(p.id)} testID={`live-pub-${p.id}`} />
              ))}
              {now.map((e) => (
                <Row key={e.id} icon="live" title={e.title} detail={`YuhEvent · ${who(e.host)}`} onPress={() => openEvent(nav, e.id)} testID={`live-event-${e.id}`} />
              ))}
            </Section>
          ) : null}
          {later.length ? (
            <Section title={w.t('home.liveSoon')}>
              {later.map((e) => (
                <Row key={e.id} icon="events" title={e.title} detail={`${eventWhen(w, e.startsAt)} · ${who(e.host)}${e.youAreGoing ? ` · ${w.t('home.reminded')}` : ''}`} onPress={() => openEvent(nav, e.id)} testID={`live-later-${e.id}`} />
              ))}
            </Section>
          ) : null}
        </>
      )}
    </Page>
  );
}

/** YuhSave: your lists (Watch later first) and what is kept on this phone to watch offline. */
export function SaveFamily({ nav }: { nav: Navigate }) {
  const { w, snap } = useApp();
  const me = snap.me;
  return (
    <Page testID="screen-home.save">
      <FamilyChips nav={nav} here="save" />
      <Padded>
        <Text variant="body.secondary" tone="secondary" style={{ fontWeight: '600' }}>{w.t('home.saveAbout')}</Text>
      </Padded>
      <Downloaded />
      {me && snap.connection !== 'offline' ? <ListsSection userId={me.userId} mine testID="save-lists" /> : null}
    </Page>
  );
}

/** YuhLessons: YuhLearn's home, with its lessons and courses. */
export function LessonsFamily({ nav }: { nav: Navigate }) {
  return (
    <Page testID="screen-home.lessons">
      <FamilyChips nav={nav} here="lessons" />
      <LearnHome nav={nav} />
    </Page>
  );
}
