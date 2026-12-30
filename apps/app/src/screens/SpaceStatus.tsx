/**
 * How a YuhSpace stands (registers/violations.v1.json spaces; owner, 2026-12-30): what is off and until when, each
 * decision with its rule and what comes next, the appeal, and what those who run it can do. Members never see it.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { SpaceStatus as Status } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { isSpaceLimit, spaceSteps, type SpaceLimit } from '@yuhshi/registers/violations';
import { space } from '@yuhshi/tokens';
import { Banner, Button, EmptyState, Icon, Row, Skeleton, Text, TextField, Waiting, useTheme, type IconName } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { Block, dayOf, RuleCard, ruleWords, StandingCard, Steps } from '../components/Violation';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import { openSpace } from './Spaces';
import { statusSpace } from '../space-status';
import type { Navigate } from './Shell';

type W = ReturnType<typeof useApp>['w'];
type Decision = Status['decisions'][number];
const ICONS: Record<SpaceLimit, IconName> = { approve: 'show', find: 'search', join: 'friends', live: 'live', write: 'text' };
const limitWords = (w: W, l: string) => w.t(`sst.l.${l}` as WordKey);
/** Joined to approve means everything before it too: said in one line each, never as one long sentence. */
const linesOf = (w: W, limits: readonly string[]) => limits.filter(isSpaceLimit).map((l) => limitWords(w, l));
const timeOf = (w: W, days: number | null) => (days === 14 ? w.t('sst.days14') : days === 30 ? w.t('acct.days30') : w.t('acct.days', { n: w.number(days ?? 0) }));
const whatOf = (w: W, d: Decision) => w.t(`sst.why.${d.why}` as WordKey);

export function SpaceStatus({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const id = statusSpace();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<'offline' | 'gone' | 'other' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [appeal, setAppeal] = useState(false);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [how, setHow] = useState(false);
  const load = useCallback(async () => {
    if (!id) return setError('gone');
    setError(null);
    const r = await session.api.get<Status>(`/v1/spaces/${id}/status`);
    if (r.ok) setStatus(r.data);
    else setError(r.kind === 'offline' ? 'offline' : r.kind === 'refused' && r.code === 'notFound' ? 'gone' : 'other');
  }, [id, session]);
  useEffect(() => void load(), [load, snap.connection]);

  if (!status) {
    if (error === 'offline') return <Page testID="space-status"><EmptyState kind="offline" icon="offline" title={w.t('sst.title')} body={w.t('safety.needsConnection')} /></Page>;
    if (error) return <Page testID="space-status"><Padded><Banner tone="info" icon="offline" message={w.t(error === 'gone' ? 'sst.gone' : 'common.somethingWrong')} action={error === 'gone' ? undefined : { label: w.t('common.tryAgain'), onPress: () => void load() }} testID="space-status-problem" /></Padded></Page>;
    return <Page testID="space-status"><Skeleton shape="list" rows={3} /><Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} /></Page>;
  }
  const running = (d: Decision) => d.counting || d.closing || Boolean(d.until && d.until > new Date().toISOString());
  const now = status.decisions.filter(running);
  const before = status.decisions.filter((d) => !running(d));
  const d = status.decisions.find((x) => x.id === open) ?? null;
  const mayAppeal = d !== null && status.canAppeal && !d.appeal && !d.reversed && new Date(d.appealUntil) > new Date();
  const close = () => {
    setOpen(null);
    setAppeal(false);
    setProblem(null);
  };
  const send = async () => {
    if (!d) return;
    setBusy(true);
    const r = await session.api.post(`/v1/spaces/${status.space.id}/status/${d.id}/appeal`, { note: words });
    setBusy(false);
    // What was written stays in the box when sending fails.
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('safety.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    setWords('');
    close();
    setNote(w.t('safety.appealSent'));
    void load();
  };
  const followsOf = (x: Decision): string[] =>
    x.outcome === 'removal' ? [w.t('sst.c.closed')] : x.closing ? [w.t('sst.c.closing')] : x.outcome === 'warning' ? [w.t('acct.c.warning')] : [x.until ? w.t('sst.c.until', { date: dayOf(w, x.until) }) : w.t('acct.untilAppeal')];
  const state = (x: Decision) => (x.appeal ? (x.appeal.status === 'open' ? w.t('safety.appealOpen') : w.t(`safety.appealOutcome.${x.appeal.outcome}` as WordKey)) : null);
  const row = (x: Decision) => <Row key={x.id} title={ruleWords(w, x.rule)} detail={[w.date(x.decidedAt), x.reversed ? w.t('acct.reversed') : x.outcome === 'limit' && x.until ? w.t('acct.until', { date: dayOf(w, x.until) }) : followsOf(x)[0], state(x)].filter(Boolean).join(' · ')} onPress={() => setOpen(x.id)} testID={`space-decision-${x.id}`} />;

  return (
    <Page testID="space-status">
      <Padded>
        <View style={{ gap: space.md }}>
          <Text variant="heading.section" style={{ writingDirection: 'auto' } as object}>{status.space.name}</Text>
          <StandingCard standing={status.standing} title={w.t(`sst.is.${status.standing}` as WordKey)} body={w.t(`sst.is.${status.standing}.body` as WordKey)} />
          {note ? <Banner tone="success" icon="check" message={note} testID="space-status-note" /> : null}
        </View>
      </Padded>
      {status.off.length && status.standing !== 'closed' ? (
        <Section title={w.t('sst.off')}>
          {status.off.map((x) => (isSpaceLimit(x.limit) ? <Row key={x.limit} icon={ICONS[x.limit]} title={limitWords(w, x.limit)} detail={x.until ? w.t('acct.until', { date: dayOf(w, x.until) }) : w.t('acct.untilAppeal')} testID={`space-off-${x.limit}`} /> : null))}
        </Section>
      ) : null}
      {now.length ? <Section title={w.t('acct.now')} hint={w.t('acct.nowHint')}>{now.map(row)}</Section> : null}
      {before.length ? <Section title={w.t('acct.before')}>{before.map(row)}</Section> : null}
      {status.standing === 'closed' ? null : (
        <Section title={w.t('sst.do')} hint={w.t('sst.doHint')}>
          <Row icon="report" title={w.t('sst.do.reports')} detail={w.t('sst.do.reportsHint')} onPress={() => openSpace(nav, status.space.id, 'moderation')} testID="space-do-reports" />
          <Row icon="friends" title={w.t('sst.do.people')} detail={w.t('sst.do.peopleHint')} onPress={() => openSpace(nav, status.space.id, 'members')} testID="space-do-people" />
        </Section>
      )}
      <Section><Row icon="yuh-faq" title={w.t('acct.how')} detail={w.t('acct.howRow')} onPress={() => setHow(true)} testID="space-status-how" /></Section>
      <Padded><Text variant="meta.footnote" tone="secondary">{w.t('sst.never')}</Text></Padded>

      <AppSheet
        open={d !== null}
        title={appeal ? w.t('safety.appealTitle') : w.t('sst.one')}
        onClose={close}
        testID="space-decision-sheet"
        footer={mayAppeal && !appeal ? <Button fullWidth variant="secondary" label={w.t('safety.appeal')} onPress={() => setAppeal(true)} testID="space-appeal" /> : undefined}
      >
        {d ? appeal ? (
          <View style={{ gap: space.md }}>
            <Text variant="body.secondary" tone="secondary">{w.t('acct.appeals')}</Text>
            <TextField label={w.t('safety.appealNote')} value={words} onChangeText={setWords} multiline maxLength={safety.appeals.noteMaxChars} testID="space-appeal-note" />
            {problem ? <Banner tone="warning" icon="failed" message={problem} testID="space-appeal-problem" /> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
              <Button label={w.t('safety.appealSend')} loading={busy} onPress={() => void send()} testID="space-appeal-send" />
              <Button label={w.t('common.cancel')} variant="ghost" onPress={() => setAppeal(false)} />
            </View>
          </View>
        ) : (
          <View style={{ gap: space.lg }}>
            <View style={{ gap: space.xxs }}>
              <Text variant="body.primary" style={{ fontWeight: '700' }}>{whatOf(w, d)}</Text>
              <Text variant="body.secondary" tone="secondary">{w.date(d.decidedAt)}</Text>
              {d.its ? <Text variant="body.secondary" numberOfLines={3} style={{ writingDirection: 'auto' } as object}>{isolate(`“${d.its}”`)}</Text> : null}
            </View>
            {d.reversed ? <Banner tone="success" icon="check" message={w.t('acct.reversed')} /> : (
              <Block title={w.t('acct.follows')}>
                {followsOf(d).map((x) => <Text key={x} variant="body.primary">{x}</Text>)}
                {d.closing || d.outcome === 'removal' ? null : linesOf(w, d.limits).map((x) => <Line key={x} words={x} />)}
              </Block>
            )}
            {d.why === 'itself' && !d.reversed && d.outcome !== 'removal' ? <Text variant="body.primary" testID="space-fix">{w.t('sst.fix')}</Text> : null}
            {d.next && !d.reversed ? <Block title={w.t('acct.next')}><Text variant="body.primary" testID="space-next">{nextWords(w, d.next)}</Text></Block> : null}
            <Block title={w.t('acct.rule')}><RuleCard rule={d.rule} /></Block>
            {d.appeal ? <Banner tone="info" icon="mutual-yes" message={state(d)!} testID="space-appeal-state" /> : <Text variant="meta.footnote" tone="secondary">{status.canAppeal ? w.t('safety.appealUntil', { date: w.date(d.appealUntil) }) : w.t('sst.whoAppeals')}</Text>}
          </View>
        ) : null}
      </AppSheet>
      <AppSheet open={how} title={w.t('acct.how')} onClose={() => setHow(false)} testID="space-how-sheet">
        <View style={{ gap: space.lg }}>
          <Text variant="body.secondary" tone="secondary">{w.t('sst.howLead')}</Text>
          <Steps testID="space-steps" steps={spaceSteps().map((s, i, all) => ({ label: i === all.length - 1 ? w.t('acct.nthOn', { n: w.number(s.from) }) : w.t('acct.nth', { n: w.number(s.from) }), words: nextWords(w, { days: s.days, limits: s.limits, closing: s.outcome === 'removal' }) }))} />
          <View style={{ gap: space.sm }}>
            {(['sst.how.runner', 'sst.how.left', 'sst.how.many', 'sst.how.serious', 'sst.how.zero', 'acct.person', 'acct.appeals', 'sst.how.members'] as const).map((k) => <Text key={k} variant="body.secondary" tone="secondary">{w.t(k)}</Text>)}
          </View>
        </View>
      </AppSheet>
    </Page>
  );
}
/** What comes at a step: only its newest part and the time, since each step holds the ones before. */
const nextWords = (w: W, n: { days: number | null; limits: readonly string[]; closing: boolean }): string => {
  if (n.closing) return w.t('sst.n.close');
  if (!n.limits.length) return w.t('acct.n.warning');
  const step = n.limits.includes('approve') ? 'approve' : n.limits.includes('live') ? 'live' : 'find';
  return w.t(`sst.n.${step}` as WordKey, { time: timeOf(w, n.days) });
};
function Line({ words }: { words: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
      <Icon name="lock" size={20} color={colors.text.secondary} />
      <Text variant="body.secondary" style={{ flex: 1 }}>{words}</Text>
    </View>
  );
}
