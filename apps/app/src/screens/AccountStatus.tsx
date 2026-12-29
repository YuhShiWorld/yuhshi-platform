/**
 * Account status (registers/violations.v1.json; owner, 2026-12-29: "same facebook style"): how the account stands, what
 * is off and until when, each decision with its rule and what comes next, the lesson that clears a first warning, and
 * the way to disagree. Only the person sees it. A short page: every decision opens in a sheet.
 */
import { useState } from 'react';
import { View } from 'react-native';
import type { DecisionAboutMe } from '@yuhshi/contracts';
import { safety } from '@yuhshi/registers';
import type { WordKey } from '@yuhshi/i18n';
import { isFeature } from '@yuhshi/registers/violations';
import { iconSize, parts, space } from '@yuhshi/tokens';
import { Banner, Button, EmptyState, Icon, Row, Skeleton, Text, Waiting, useSpacing, useTheme, type IconName } from '@yuhshi/ui';
import { useAccountStatus } from '../account-status';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { AppealForm, dayOf, FEATURE_ICONS, featureName, followsOf, HowItWorks, Lesson, RuleCard, ruleWords, titleOf, ViolationView } from '../components/Violation';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import { CounterNoticeBox } from './Legal';
import type { Navigate } from './Shell';

const LOOK: Record<string, { icon: IconName; tone: 'success' | 'info' | 'warning' | 'error' }> = {
  good: { icon: 'check', tone: 'success' }, warned: { icon: 'safety', tone: 'info' }, limited: { icon: 'lock', tone: 'warning' }, risk: { icon: 'failed', tone: 'error' }, paused: { icon: 'pause', tone: 'error' }, closed: { icon: 'lock', tone: 'error' },
};

export function AccountStatusScreen({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { cardPadding } = useSpacing();
  const { status, error, reload } = useAccountStatus(true);
  const [open, setOpen] = useState<string | null>(null);
  const [doing, setDoing] = useState<'read' | 'appeal' | 'lesson'>('read');
  const [note, setNote] = useState<string | null>(null);
  const [how, setHow] = useState(false);
  const [rules, setRules] = useState(false);

  if (!status) {
    if (error === 'offline') return <Page testID="decisions"><EmptyState kind="offline" icon="offline" title={w.t('acct.title')} body={w.t('safety.needsConnection')} /></Page>;
    if (error) return <Page testID="decisions"><Padded><Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} action={{ label: w.t('common.tryAgain'), onPress: () => void reload() }} /></Padded></Page>;
    return <Page testID="decisions"><Skeleton shape="list" rows={3} /><Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} /></Page>;
  }
  const look = LOOK[status.standing]!;
  const pick = (d: DecisionAboutMe, what: typeof doing = 'read') => {
    setDoing(what);
    setOpen(d.id);
  };
  const running = (d: DecisionAboutMe) => Boolean(d.counting || d.closing || (!d.reversed && !d.learned && d.until && d.until > new Date().toISOString()));
  const now = status.decisions.filter(running);
  const before = status.decisions.filter((d) => !running(d));
  const d = status.decisions.find((x) => x.id === open) ?? null;
  const mayAppeal = d !== null && !d.appeal && !d.reversed && !d.learned && new Date(d.appealUntil) > new Date();
  const copyright = d?.rule === 'intellectual-property' && !d.reversed;
  const paused = status.limit?.until;

  const row = (x: DecisionAboutMe) => (
    <Row
      key={x.id}
      title={ruleWords(w, x.rule)}
      detail={[x.org ? isolate(x.org) : null, w.date(x.decidedAt), x.reversed ? w.t('acct.reversed') : x.learned ? w.t('acct.learned') : followsOf(w, x)[0], x.appeal ? (x.appeal.status === 'open' ? w.t('safety.appealOpen') : w.t(`safety.appealOutcome.${x.appeal.outcome}` as WordKey)) : null].filter(Boolean).join(' · ')}
      onPress={() => pick(x)}
      testID={`decision-${x.id}`}
    />
  );
  return (
    <Page testID="decisions">
      <Padded>
        <View accessibilityRole="summary" style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start', padding: cardPadding ?? parts.card.padding, borderRadius: parts.card.radius, backgroundColor: colors.background.card, borderWidth: 1, borderColor: colors.border.subtle }} testID={`standing-${status.standing}`}>
          <Icon name={look.icon} size={iconSize.lg} color={colors.state[look.tone].bright} />
          <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t(`acct.is.${status.standing}` as WordKey)}</Text>
            <Text variant="body.secondary" tone="secondary">{[paused ? w.t('acct.until', { date: dayOf(w, paused) }) : null, w.t(`acct.is.${status.standing}.body` as WordKey)].filter(Boolean).join('. ')}</Text>
          </View>
        </View>
        {note ? <View style={{ paddingTop: space.md }}><Banner tone="success" icon="check" message={note} testID="status-note" /></View> : null}
      </Padded>
      {status.off.length ? (
        <Section title={w.t('acct.off')}>
          {status.off.map((x) => {
            const because = status.decisions.find((y) => y.id === x.decisionId);
            return <Row key={`${x.feature}${x.org ?? ''}`} icon={isFeature(x.feature) ? FEATURE_ICONS[x.feature] : 'lock'} title={featureName(w, x.feature)} detail={[x.org ? isolate(x.org) : null, x.until ? w.t('acct.until', { date: dayOf(w, x.until) }) : w.t('acct.untilAppeal')].filter(Boolean).join(' · ')} onPress={() => because && pick(because)} testID={`off-${x.feature}`} />;
          })}
        </Section>
      ) : null}
      {now.length ? <Section title={w.t('acct.now')} hint={w.t('acct.nowHint')}>{now.map(row)}</Section> : null}
      {before.length ? <Section title={w.t('acct.before')}>{before.map(row)}</Section> : null}
      <Section>
        <Row icon="yuh-faq" title={w.t('acct.how')} detail={w.t('acct.howRow')} onPress={() => setHow(true)} testID="open-how" />
        <Row icon="safety" title={w.t('acct.rules')} detail={w.t('acct.rulesRow')} onPress={() => setRules(true)} testID="open-rules" />
      </Section>
      <Padded><Text variant="meta.footnote" tone="secondary">{w.t('acct.never')}</Text></Padded>

      <AppSheet
        open={d !== null}
        title={d ? (doing === 'lesson' ? w.t('acct.clear') : doing === 'appeal' ? w.t('safety.appealTitle') : titleOf(w, d)) : ''}
        onClose={() => setOpen(null)}
        testID="decision-sheet"
        footer={!d || doing !== 'read' || copyright ? undefined : (
          <View style={{ gap: space.sm }}>
            {d.lesson ? <Button fullWidth label={w.t('acct.clear')} onPress={() => setDoing('lesson')} testID="decision-lesson" /> : null}
            {mayAppeal ? <Button fullWidth variant="secondary" label={w.t('safety.appeal')} onPress={() => setDoing('appeal')} testID={`appeal-${d.id}`} /> : null}
            {d.rule === 'self-harm' ? <Button fullWidth icon="safety" label={w.t('help.title')} onPress={() => nav.open('settings.safety.help')} testID="decision-help" /> : null}
          </View>
        )}
      >
        {d ? doing === 'appeal' ? (
          <AppealForm decisionId={d.id} onCancel={() => setDoing('read')} onDone={() => {
            setOpen(null);
            setNote(w.t('safety.appealSent'));
            void reload();
          }} />
        ) : doing === 'lesson' ? (
          <Lesson d={d} onCancel={() => setDoing('read')} onDone={() => {
            setOpen(null);
            setNote(w.t('acct.clearDone'));
            void reload();
          }} />
        ) : (
          <View style={{ gap: space.lg }}>
            <ViolationView d={d} />
            {d.lesson ? <Text variant="body.secondary" tone="secondary">{w.t('acct.clearHint')}</Text> : null}
            {d.appeal ? <Banner tone="info" icon="mutual-yes" message={d.appeal.status === 'open' ? w.t('safety.appealOpen') : w.t(`safety.appealOutcome.${d.appeal.outcome}` as WordKey)} testID="decision-appeal-state" /> : mayAppeal && !copyright ? <Text variant="meta.footnote" tone="secondary">{w.t('safety.appealUntil', { date: w.date(d.appealUntil) })}</Text> : null}
            {/* A copyright removal is answered with a counter-notice (G6); everything else with an appeal. */}
            {copyright ? <CounterNoticeBox decisionId={d.id} /> : null}
          </View>
        ) : null}
      </AppSheet>
      <HowItWorks open={how} onClose={() => setHow(false)} />
      <AppSheet open={rules} title={w.t('acct.rules')} onClose={() => setRules(false)} testID="rules-sheet">
        <View style={{ gap: space.xl }}>{safety.guidelines.map((g) => <RuleCard key={g.id} rule={g.id} />)}</View>
      </AppSheet>
    </Page>
  );
}
