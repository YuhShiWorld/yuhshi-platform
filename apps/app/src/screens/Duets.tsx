/**
 * YuhDuets (registers/duets.v1.json; Master Blueprint L23): what waits for your yes, the ones up with your yes, and
 * your own. Only the two people in a YuhDuet ever see it here. Nothing is counted, and a no never says why.
 */
import { PersonDoor } from '../components/PersonDoor';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { duets as D } from '@yuhshi/registers/duets';
import { space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Card, Flag, handleText, IconButton, Skeleton, Text, threadHue } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { LessonPlayer, type LessonPlayerHandle, type Played } from '../components/LessonPlayer';
import { ReportSheet } from '../components/Report';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';

type Person = { userId: string; username: string | null; displayName: string | null; country: string | null };
export type DuetRow = {
  id: string; yours: boolean; title: string | null; firstTitle: string | null; with: Person | null; at: string;
  state: 'checking' | 'waiting' | 'yes' | 'no' | 'gone';
  video: Omit<Played, 'id' | 'title' | 'stepList'> | null;
};
const nothing = () => undefined;

export function Duets({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [rows, setRows] = useState<DuetRow[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [no, setNo] = useState<DuetRow | null>(null);
  const [report, setReport] = useState<DuetRow | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<{ duets: DuetRow[] }>('/v1/duets');
    if (r.ok) {
      setRows(r.data.duets);
      setProblem(null);
    } else setProblem(r.kind === 'offline' ? w.t('duet.offline') : (r.message ?? w.t('common.somethingWrong')));
  }, [session, w]);
  useEffect(() => void load(), [load, snap.connection]);
  const nameOf = (p: Person | null) => (p?.username ? handleText(p.username) : isolate(p?.displayName ?? w.t('video.someone')));
  const answer = async (d: DuetRow, yes: boolean) => {
    setBusy(d.id);
    setSaid(null);
    const r = await session.api.post(`/v1/duets/${d.id}/answer`, { yes });
    setBusy(null);
    setNo(null);
    if (!r.ok) {
      setProblem(r.kind === 'offline' ? w.t('duet.offline') : (r.message ?? w.t('common.somethingWrong')));
      if (r.kind !== 'offline') void load();
      return;
    }
    const words = w.t(yes ? 'duet.saidYes' : d.state === 'yes' ? 'duet.takenDown' : 'duet.saidNo', { name: nameOf(d.with) });
    setSaid(words);
    setPlaying(null);
    AccessibilityInfo.announceForAccessibility(words);
    await load();
  };
  const all = rows ?? [];
  const groups: Array<{ id: string; title: string; hint?: string; rows: DuetRow[] }> = [
    { id: 'waiting', title: w.t('duet.waiting'), hint: w.t('duet.waitingHint', { n: w.number(D.keepAskedDays) }), rows: all.filter((d) => !d.yours && d.state === 'waiting') },
    { id: 'yes', title: w.t('duet.withYou'), hint: w.t('duet.withYouHint'), rows: all.filter((d) => !d.yours && d.state === 'yes') },
    { id: 'mine', title: w.t('duet.mine'), rows: all.filter((d) => d.yours) },
  ];
  const card = (d: DuetRow) => (
    <DuetCard
      key={d.id}
      d={d}
      name={nameOf(d.with)}
      playing={playing === d.id}
      busy={busy === d.id}
      onPlay={() => setPlaying(playing === d.id ? null : d.id)}
      onYes={() => void answer(d, true)}
      onNo={() => setNo(d)}
      onReport={() => setReport(d)}
    />
  );
  return (
    <Page testID="screen-discover.duets">
      <Padded>
        <Text variant="body.primary">{w.t('duet.about')}</Text>
        {said ? <Banner tone="success" icon="check" message={said} testID="duet-said" /> : null}
        {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="duets-problem" /> : null}
      </Padded>
      {rows === null ? (problem ? null : <Padded><Skeleton shape="list" rows={3} /></Padded>) : all.length ? (
        groups.filter((g) => g.rows.length).map((g) => (
          <Section key={g.id} flat title={g.title} {...(g.hint ? { hint: g.hint } : {})}>
            <Padded>
              <View style={{ gap: space.md }} testID={`duets-${g.id}`}>{g.rows.map(card)}</View>
            </Padded>
          </Section>
        ))
      ) : (
        <Padded>
          <View style={{ gap: space.md }} testID="duets-empty">
            <Text variant="heading.card" accessibilityRole="header">{w.t('duet.none')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('duet.noneMake')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('duet.noneAllow')}</Text>
            <Button fullWidth variant="secondary" icon="video" label={w.t('video.mine')} onPress={() => nav.open('discover.mine')} testID="duets-to-mine" />
          </View>
        </Padded>
      )}
      <AppSheet open={no !== null} title={w.t(no?.state === 'yes' ? 'duet.takeDownAsk' : 'duet.noAsk')} onClose={() => setNo(null)} testID="duet-no-sheet">
        {no ? (
          <View style={{ gap: space.md, paddingBottom: space.sm }}>
            <Text variant="body.secondary" tone="secondary">{w.t('duet.noLine', { name: nameOf(no.with) })}</Text>
            <Button variant="destructive" fullWidth loading={busy === no.id} label={w.t(no.state === 'yes' ? 'duet.takeDown' : 'duet.noDelete')} onPress={() => void answer(no, false)} testID="duet-no-go" />
          </View>
        ) : null}
      </AppSheet>
      {report?.with ? <ReportSheet nav={nav} open onClose={() => setReport(null)} about={{ from: { kind: 'post', id: report.id }, only: { userId: report.with.userId, username: report.with.username, name: nameOf(report.with) } }} testID="duet-report-sheet" /> : null}
    </Page>
  );
}

function DuetCard({ d, name, playing, busy, onPlay, onYes, onNo, onReport }: { d: DuetRow; name: string; playing: boolean; busy: boolean; onPlay: () => void; onYes: () => void; onNo: () => void; onReport: () => void }) {
  const { w } = useApp();
  const control = useRef<LessonPlayerHandle | null>(null);
  const title = d.title ? isolate(d.title) : w.t('duet.untitled');
  const other = d.with;
  const watchable = d.video !== null && d.state !== 'no' && d.state !== 'gone';
  return (
    <Card testID={`duet-${d.id}`}>
      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          {other ? <PersonDoor person={other} inside><Avatar name={other.displayName ?? other.username ?? name} hue={threadHue(other.userId)} size={40} /></PersonDoor> : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs }}>
              <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{w.t(d.yours ? 'duet.withName' : 'duet.byName', { name })}</Text>
              {other?.country ? <Flag code={other.country} size={20} /> : null}
            </View>
          </View>
          {!d.yours && other ? <IconButton icon="report" accessibilityLabel={w.t('duet.report', { name })} onPress={onReport} testID={`duet-report-${d.id}`} /> : null}
        </View>
        <Text variant="heading.card">{title}</Text>
        {d.firstTitle && !d.yours ? <Text variant="body.secondary" tone="secondary">{w.t('duet.yourVideo', { title: isolate(d.firstTitle) })}</Text> : null}
        {d.yours ? <Text variant="body.secondary" testID={`duet-state-${d.id}`}>{w.t(`duet.state.${d.state}`, { name })}</Text> : null}
        {playing && d.video ? (
          <LessonPlayer lesson={{ ...d.video, id: d.id, title: d.title, stepList: [{ title: null, from: 0, to: d.video.seconds }] as unknown as Played['stepList'] }} path={`/v1/duets/${d.id}`} kind="YuhDuet" startAt={0} next={false} onStep={nothing} onWatched={nothing} onNext={nothing} control={control} />
        ) : null}
        {watchable ? <Button fullWidth size="sm" variant="secondary" icon={playing ? 'close' : 'play'} label={w.t(playing ? 'duet.closeVideo' : 'duet.watch')} accessibilityLabel={w.t(playing ? 'duet.closeVideo' : 'duet.watchNamed', { title })} onPress={onPlay} testID={`duet-watch-${d.id}`} /> : null}
        {!d.yours && d.state === 'waiting' ? (
          <View style={{ gap: space.sm }}>
            <Button fullWidth size="sm" loading={busy} icon="check" label={w.t('duet.yes')} onPress={onYes} testID={`duet-yes-${d.id}`} />
            <Button fullWidth size="sm" variant="secondary" disabled={busy} label={w.t('duet.no')} onPress={onNo} testID={`duet-no-${d.id}`} />
          </View>
        ) : null}
        {!d.yours && d.state === 'yes' ? <Button fullWidth size="sm" variant="secondary" disabled={busy} label={w.t('duet.takeDown')} onPress={onNo} testID={`duet-down-${d.id}`} /> : null}
      </View>
    </Card>
  );
}
