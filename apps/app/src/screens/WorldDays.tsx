/**
 * Days the world shares (registers/world-days.v1.json; Master Blueprint D3 and D6): countries that have just opened, and
 * two cities paired for a day. Which city someone knows is their own tap and shown to nobody. No numbers.
 */
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import { divided as city } from '@yuhshi/registers/world-days';
import { iconSize, neutral, parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, DaySky, DayTitle, EmptyState, Flag, Icon, OnVideo, pressStyle, Skeleton, Text, useReducedMotion, useSpacing } from '@yuhshi/ui';
import { Padded, Page } from '../components/Chrome';
import { useApp } from '../context';
import { requestCreate, requestWatch } from '../viewer-bus';
import type { Navigate } from './Shell';

type City = { city: string; country: string };
type Twin = { id: string; day: string; a: City; b: City; topic: string; mine: 'a' | 'b' | null };
type Data = { openings: Array<{ country: string; on: string }>; twins: Twin[] };
/** The date in this person's own time zone. */
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function useWorldDays(): { data: Data | null; failed: boolean; load: () => Promise<void> } {
  const { session, snap } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const offline = snap.connection === 'offline';
  const load = useCallback(async () => {
    setFailed(false);
    const r = await session.api.get<Data>('/v1/world-days');
    if (r.ok) setData({ openings: r.data.openings ?? [], twins: (r.data.twins ?? []).filter((t) => t.day >= localDate()) });
    else setFailed(true);
  }, [session]);
  useEffect(() => {
    if (!offline) void load();
  }, [load, offline]);
  return { data, failed, load };
}

/** On YuhWorld, only while there is something: a country that has just opened, or a city twin day within a week. */
export function WorldDaysCard({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  const { edge, cardPadding } = useSpacing();
  const reduced = useReducedMotion();
  const { data } = useWorldDays();
  const open = data?.openings[0];
  const twin = data?.twins.find((t) => Date.parse(t.day) - Date.parse(localDate()) <= 7 * 86_400_000);
  if (!open && !twin) return null;
  const title = open ? w.t('days.open', { country: w.country(open.country) }) : w.t('days.pair', { a: city(twin!.a.city), b: city(twin!.b.city) });
  const line = open ? w.t('days.openLine') : twin!.day === localDate() ? w.t('days.today') : w.date(`${twin!.day}T12:00:00.000Z`, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${title.replaceAll('\u00AD', '')}. ${line}`} onPress={() => nav.open('world.days')} testID="world-days-card" {...({ dataSet: { part: 'card' } } as object)} style={({ pressed }) => [{ marginHorizontal: edge, borderRadius: parts.card.radius, overflow: 'hidden', padding: cardPadding ?? space.md }, pressStyle(pressed, reduced)]}>
      <OnVideo>
        <DaySky />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: cardPadding ? space.sm : space.md }}>
          <View style={{ flexDirection: cardPadding ? 'column' : 'row', gap: space.xxs }}>{(open ? [open.country] : [twin!.a.country, twin!.b.country]).map((c) => <Flag key={c} code={c} size={28} />)}</View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <DayTitle header={false}>{title}</DayTitle>
            <Text variant="body.secondary" tone="secondary">{line}</Text>
          </View>
          <Icon name="forward" size={iconSize.sm} color={neutral.white} />
        </View>
      </OnVideo>
    </Pressable>
  );
}

export function WorldDays({ nav }: { nav: Navigate }) {
  const { w, session, snap, country } = useApp();
  const { data, failed, load } = useWorldDays();
  const [asked, setAsked] = useState<string | null>(null);
  const [problem, setProblem] = useState(false);
  const offline = snap.connection === 'offline';
  const ask = async (key: string, more: object) => {
    setProblem(false);
    const ok = await session.queue('exchange.requested', newId('exchange'), { matching: 'surprise-me', length: 'classic', ...more }, 'essential');
    if (ok) setAsked(key);
    else setProblem(true);
  };
  const videos = (topic: string) => (
    <>
      <Button size="sm" variant="secondary" icon="play" label={w.t('days.watch')} onPress={() => { requestWatch({ kind: 'topic', topics: [topic] }); nav.switchTo('discover'); }} />
      <Button size="sm" variant="ghost" icon="add" label={w.t('days.share')} onPress={() => requestCreate('glints', topic)} />
    </>
  );
  const done = <Banner tone="success" icon="check" message={w.t('days.asked')} action={{ label: w.t('days.see'), onPress: () => nav.open('world.yuhshi') }} testID="days-asked" />;
  return (
    <Page testID="world-days">
      <Padded><Text variant="body.primary">{w.t('days.intro')}</Text></Padded>
      {offline ? <Padded><Banner tone="info" icon="offline" message={w.t('days.offline')} testID="days-offline" /></Padded>
        : failed ? <Padded><Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="days-failed" /></Padded>
        : !data ? <Padded><Skeleton shape="list" rows={2} /></Padded> : null}
      {problem ? <Padded><Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} testID="days-problem" /></Padded> : null}
      <Padded>
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          {data?.openings.map((o) => (
            <Card key={o.country} testID={`days-open-${o.country}`}>
              <View style={{ gap: space.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <Flag code={o.country} size={28} />
                  <Text variant="heading.card" style={{ flexShrink: 1 }}>{w.t('days.open', { country: w.country(o.country) })}</Text>
                </View>
                <Text variant="body.secondary">{w.t(country === o.country ? 'days.openYours' : 'days.openWhat', { country: w.country(o.country) })}</Text>
                {asked === o.country ? done : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Button size="sm" variant="primary" icon="exchange" label={country === o.country ? w.t('days.start') : w.t('days.meet', { place: w.country(o.country) })} onPress={() => void ask(o.country, country === o.country ? {} : { country: o.country })} testID={`days-meet-${o.country}`} />
                  </View>
                )}
              </View>
            </Card>
          ))}
          {data?.twins.map((t) => {
            const now = t.day === localDate();
            return (
              <Card key={t.id} testID={`days-twin-${t.id}`}>
                <View style={{ gap: space.sm }}>
                  <Text variant="meta.footnote" tone="secondary">{now ? w.t('days.today') : w.date(`${t.day}T12:00:00.000Z`, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}</Text>
                  <View style={{ flexDirection: 'row', gap: space.xs }}>
                    <Flag code={t.a.country} size={24} />
                    <Flag code={t.b.country} size={24} />
                  </View>
                  <Text variant="heading.card">{w.t('days.pair', { a: city(t.a.city), b: city(t.b.city) })}</Text>
                  <Text variant="body.secondary">{w.t(now ? 'days.twinNow' : 'days.twinSoon')}</Text>
                  {asked === t.id || t.mine ? done : now ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      {(['a', 'b'] as const).map((side) => <Button key={side} size="sm" variant="primary" label={w.t('days.know', { city: city(t[side].city) })} onPress={() => void ask(t.id, { twin: { day: t.id, side } })} testID={`days-${side}-${t.id}`} />)}
                    </View>
                  ) : null}
                  {now ? <Text variant="meta.footnote" tone="secondary">{w.t('days.private')}</Text> : null}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{videos(t.topic)}</View>
                </View>
              </Card>
            );
          })}
          {data && !data.openings.length && !data.twins.length ? <EmptyState kind="first-use" icon="world" title={w.t('days.none')} body={w.t('days.noneHint')} testID="days-none" /> : null}
        </View>
      </Padded>
    </Page>
  );
}
