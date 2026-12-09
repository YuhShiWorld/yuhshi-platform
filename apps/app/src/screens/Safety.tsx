/**
 * Safety in Settings (W4.2, Master Blueprint Part XVIII): report someone, blocked people, your reports and
 * decisions about you with appeals. Reporting, blocking and appealing are saved on the phone first and sent
 * when it connects (safety goes first), so they work offline. Reasons and outcomes come from the safety register.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { newId, type DecisionAboutMe, type MyReport } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { reportReason, safety } from '@yuhshi/registers';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Choice, EmptyState, HandleField, Row, Skeleton, Text, TextField, Waiting, handleText } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { CounterNoticeBox } from './Legal';
import type { Navigate } from './Shell';

type ReasonId = (typeof safety.reasons)[number]['id'];

/** The hub: every safety tool one tap away. */
export function Safety({ nav }: { nav: Navigate }) {
  const { w, snap } = useApp();
  return (
    <Page testID="safety">
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('safety.intro')}</Text>
      </Padded>
      <Section>
        <Row icon="safety" title={w.t('help.title')} detail={w.t('help.hint')} onPress={() => nav.open('settings.safety.help')} testID="open-help" />
        <Row icon="report" title={w.t('safety.report')} detail={w.t('safety.reportHint')} onPress={() => nav.open('settings.safety.report')} testID="open-report" />
        <Row icon="block" title={w.t('safety.blocked')} onPress={() => nav.open('settings.safety.blocked')} testID="open-blocked" />
        <Row icon="safety" title={w.t('safety.myReports')} onPress={() => nav.open('settings.safety.reports')} testID="open-my-reports" />
        <Row icon="mutual-yes" title={w.t('safety.decisions')} onPress={() => nav.open('settings.safety.decisions')} testID="open-decisions" />
        <Row icon="report" title={w.t('legal.title')} detail={w.t('legal.hint')} onPress={() => nav.open('settings.safety.legal')} testID="open-legal" />
        <Row icon={snap.me?.ageChecked ? 'check' : 'lock'} title={w.t('age.title')} detail={w.t(snap.me?.ageChecked ? 'age.doneRow' : 'age.neededRow')} onPress={() => nav.open('settings.age-check')} testID="open-age-check" />
      </Section>
    </Page>
  );
}

/** Report someone by username. Hidden from the reporter at once; works offline. */
export function ReportSomeone({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [username, setUsername] = useState('');
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState('');
  const [alsoBlock, setAlsoBlock] = useState<'yes' | 'no'>('yes');
  const [errors, setErrors] = useState<{ who?: string; why?: string; note?: string }>({});
  const [done, setDone] = useState<null | 'sent' | 'saved'>(null);
  const [full, setFull] = useState(false);
  const offline = snap.connection === 'offline';
  const chosen = reason ? reportReason(reason) : undefined;

  async function send() {
    const who = username.trim().replace(/^@/, '');
    const next = {
      ...(who.length >= 3 ? {} : { who: w.t('safety.chooseWho') }),
      ...(reason ? {} : { why: w.t('safety.chooseWhy') }),
      ...(note.length <= safety.noteMaxChars ? {} : { note: w.t('safety.noteHint') }),
    };
    setErrors(next);
    if (next.who || next.why || next.note) return;
    const ok = await session.queue('report.filed', newId('report'), {
      subjectKind: 'person',
      username: who,
      reason,
      ...(note.trim() ? { note: note.trim() } : {}),
      alsoBlock: alsoBlock === 'yes',
    });
    if (!ok) return setFull(true);
    setDone(offline ? 'saved' : 'sent');
  }

  if (done) {
    return (
      <Page testID="report-done">
        <Padded>
          <View style={{ gap: space.lg }}>
            <Banner tone="success" icon={done === 'sent' ? 'check' : 'saved-locally'} message={w.t(done === 'sent' ? 'safety.sent' : 'safety.sentOffline')} testID="report-sent" />
            <Button label={w.t('common.back')} variant="secondary" onPress={nav.back} />
          </View>
        </Padded>
      </Page>
    );
  }

  return (
    <Page testID="report">
      <Padded>
        <View style={{ gap: space.lg }}>
          <HandleField
            label={w.t('safety.who')}
            value={username}
            onChangeText={setUsername}
            status={errors.who ? { state: 'problem', message: errors.who } : { state: 'idle' }}
            testID="report-username"
          />
          {/* The reasons open in a sheet (owner 2026-12-03), so the form stays short and Send stays near. */}
          <View style={{ gap: space.xs }}>
            <Text variant="label.control">{w.t('safety.why')}</Text>
            <Row icon="report" title={reason ? w.t(`safety.reason.${reason}` as WordKey) : w.t('safety.chooseReason')} detail={reason ? w.t(`safety.hint.${reason}` as WordKey) : undefined} onPress={() => setPicking(true)} testID="report-why" />
          </View>
          <AppSheet open={picking} title={w.t('safety.why')} onClose={() => setPicking(false)} testID="report-reasons">
            <Choice layout="list"
              label={w.t('safety.why')}
              value={reason}
              onChange={(r) => {
                setReason(r);
                setPicking(false);
              }}
              options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey), hint: w.t(`safety.hint.${r.id}` as WordKey) }))}
              testID="report-reason"
              flush
            />
          </AppSheet>
          {errors.why ? <Banner tone="warning" icon="failed" message={errors.why} testID="report-why-error" /> : null}
          {chosen?.queue === 'urgent' ? <Banner tone="info" icon="safety" message={w.t('safety.urgentNote')} testID="report-urgent" /> : null}
          {reason === 'self-harm' || reason === 'threat' ? (
            <Banner tone="error" icon="safety" message={w.t('safety.helpBanner')} action={{ label: w.t('help.title'), onPress: () => nav.open('settings.safety.help') }} testID="report-help" />
          ) : null}
          <TextField label={w.t('safety.note')} hint={w.t('safety.noteHint')} error={errors.note} value={note} onChangeText={setNote} multiline maxLength={safety.noteMaxChars} testID="report-note" />
          <Choice layout="list"
            label={w.t('safety.alsoBlock')}
            value={alsoBlock}
            onChange={setAlsoBlock}
            options={[
              { value: 'yes', label: w.t('common.on'), hint: w.t('safety.alsoBlockHint') },
              { value: 'no', label: w.t('common.off') },
            ]}
            testID="report-block"
            flush
          />
          {full ? <Banner tone="warning" icon="storage" message={w.t('safety.phoneFull')} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <Button label={w.t('safety.send')} onPress={() => void send()} testID="report-send" />
            <Button label={w.t('common.cancel')} variant="ghost" onPress={nav.back} />
          </View>
        </View>
      </Padded>
    </Page>
  );
}

/** Loads one list from YuhShi with honest waiting, offline and error states. */
function useList<T>(path: string, pick: (d: Record<string, unknown>) => T) {
  const { session, snap } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<'offline' | 'other' | null>(null);
  const offline = snap.connection === 'offline';
  const load = useCallback(async () => {
    setError(null);
    const r = await session.api.get<Record<string, unknown>>(path);
    if (!r.ok) {
      if (r.kind === 'signed-out') return void session.ended();
      return setError(r.kind === 'offline' ? 'offline' : 'other');
    }
    setData(pick(r.data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, path]);
  useEffect(() => {
    if (!offline) void load();
  }, [load, offline, snap.outbox.waiting]);
  return { data, error: offline ? ('offline' as const) : error, load };
}

function ListState({ testID, error, load }: { testID: string; error: 'offline' | 'other' | null; load: () => void }) {
  const { w } = useApp();
  if (error === 'offline') {
    return (
      <Page testID={testID}>
        <EmptyState kind="offline" icon="offline" title={w.t('safety.title')} body={w.t('safety.needsConnection')} />
      </Page>
    );
  }
  if (error) {
    return (
      <Page testID={testID}>
        <Padded>
          <Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} action={{ label: w.t('common.tryAgain'), onPress: load }} />
        </Padded>
      </Page>
    );
  }
  return (
    <Page testID={testID}>
      <Skeleton shape="list" rows={3} />
      <Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} />
    </Page>
  );
}

interface Blocked { userId: string; displayName: string | null; username: string | null; blockedAt: string }

/** Blocked people, with Unblock after a plain confirmation. Unblocking is silent too. */
export function BlockedPeople() {
  const { w, session } = useApp();
  const { data, error, load } = useList('/v1/blocks', (d) => d.blocked as Blocked[]);
  const [confirm, setConfirm] = useState<Blocked | null>(null);
  const [gone, setGone] = useState<Set<string>>(new Set());
  if (!data) return <ListState testID="blocked" error={error} load={() => void load()} />;
  const list = data.filter((b) => !gone.has(b.userId));
  async function unblock(b: Blocked) {
    setConfirm(null);
    if (await session.queue('block.removed', newId('block'), { userId: b.userId })) setGone(new Set([...gone, b.userId]));
  }
  return (
    <Page testID="blocked">
      {list.length === 0 ? (
        <EmptyState kind="all-done" icon="block" title={w.t('safety.blocked')} body={w.t('safety.noBlocked')} />
      ) : (
        <Section>
          {list.map((b) => {
            const name = b.displayName ?? (b.username ? handleText(b.username) : '');
            const spoken = b.displayName ?? (b.username ? `@${b.username}` : '');
            return confirm?.userId === b.userId ? (
              <Padded key={b.userId}>
                <View style={{ gap: space.md }}>
                  <Text variant="body.primary">{w.t('safety.unblockConfirm', { name })}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                    <Button label={w.t('safety.unblock')} variant="secondary" onPress={() => void unblock(b)} testID={`confirm-unblock-${b.userId}`} />
                    <Button label={w.t('common.cancel')} variant="ghost" onPress={() => setConfirm(null)} />
                  </View>
                </View>
              </Padded>
            ) : (
              <Row
                key={b.userId}
                title={name}
                detail={[b.username ? handleText(b.username) : null, w.t('safety.blockedOn', { date: w.date(b.blockedAt) })].filter(Boolean).join(' · ')}
                trailing={<Button size="sm" variant="ghost" label={w.t('safety.unblock')} accessibilityHint={spoken} onPress={() => setConfirm(b)} testID={`unblock-${b.userId}`} />}
              />
            );
          })}
        </Section>
      )}
    </Page>
  );
}

/** Your reports and what happened, with an appeal when you disagree. */
export function MyReports() {
  const { w } = useApp();
  const { data, error, load } = useList('/v1/reports', (d) => d.reports as MyReport[]);
  if (!data) return <ListState testID="my-reports" error={error} load={() => void load()} />;
  return (
    <Page testID="my-reports">
      {data.length === 0 ? (
        <EmptyState kind="all-done" icon="safety" title={w.t('safety.myReports')} body={w.t('safety.noReports')} />
      ) : (
        <Section>
          {data.map((r) => (
            <View key={r.id}>
              <Row
                title={w.t(`safety.reason.${r.reason}` as WordKey)}
                detail={[
                  w.t('safety.reportedOn', { date: w.date(r.createdAt) }),
                  r.outcome ? w.t(`safety.outcome.${r.outcome}.reporter` as WordKey) : w.t('safety.reportOpen'),
                  r.appeal ? appealWords(w, r.appeal) : null,
                ].filter(Boolean).join(' · ')}
              />
              {r.decisionId && !r.appeal && r.appealUntil && new Date(r.appealUntil) > new Date() ? <AppealBox decisionId={r.decisionId} until={r.appealUntil} /> : null}
            </View>
          ))}
        </Section>
      )}
    </Page>
  );
}

function appealWords(w: ReturnType<typeof useApp>['w'], a: NonNullable<MyReport['appeal']>): string {
  return a.status === 'open' ? w.t('safety.appealOpen') : w.t(`safety.appealOutcome.${a.outcome}` as WordKey);
}

/** Decisions about you: the rule, how long, and an appeal to a different reviewer. Never who reported. */
export function DecisionsAboutMe() {
  const { w } = useApp();
  const { data, error, load } = useList('/v1/me/decisions', (d) => ({ decisions: d.decisions as DecisionAboutMe[], limit: d.limit as { outcome: string; until: string | null } | null }));
  if (!data) return <ListState testID="decisions" error={error} load={() => void load()} />;
  return (
    <Page testID="decisions">
      {data.limit ? (
        <Padded>
          <Banner tone="warning" icon="lock" message={data.limit.until ? w.t('safety.limitBanner', { date: w.date(data.limit.until) }) : w.t('safety.closedBanner')} testID="limit-banner" />
        </Padded>
      ) : null}
      {data.decisions.length === 0 ? (
        <EmptyState kind="all-done" icon="mutual-yes" title={w.t('safety.decisions')} body={w.t('safety.noDecisions')} />
      ) : (
        <Section>
          {data.decisions.map((d) => (
            <View key={d.id}>
              <Row
                title={w.t(`safety.outcome.${d.outcome}.person` as WordKey)}
                detail={[w.t('safety.rule', { rule: w.t(`safety.guideline.${d.rule}` as WordKey) }), w.date(d.decidedAt), d.until ? w.t('safety.until', { date: w.date(d.until) }) : null, d.appeal ? appealWords(w, d.appeal) : null].filter(Boolean).join(' · ')}
              />
              {/* A copyright removal is answered with a counter-notice (G6); everything else with an appeal. */}
              {d.rule === 'intellectual-property' && d.outcome === 'content-removed' && !d.until ? (
                <CounterNoticeBox decisionId={d.id} />
              ) : !d.appeal && new Date(d.appealUntil) > new Date() ? (
                <AppealBox decisionId={d.id} until={d.appealUntil} />
              ) : null}
            </View>
          ))}
        </Section>
      )}
    </Page>
  );
}

/** Appeal in place: an optional note, sent through the outbox. */
function AppealBox({ decisionId, until }: { decisionId: string; until: string }) {
  const { w, session } = useApp();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  if (sent) return <Padded><Banner tone="success" icon="check" message={w.t('safety.appealSent')} /></Padded>;
  if (!open) {
    return (
      <Padded>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
          <Button size="sm" variant="secondary" label={w.t('safety.appeal')} onPress={() => setOpen(true)} testID={`appeal-${decisionId}`} />
          <Text variant="meta.footnote" tone="secondary">{w.t('safety.appealUntil', { date: w.date(until) })}</Text>
        </View>
      </Padded>
    );
  }
  return (
    <Padded>
      <View style={{ gap: space.md }}>
        <Text variant="heading.card">{w.t('safety.appealTitle')}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('safety.appealHint')}</Text>
        <TextField label={w.t('safety.appealNote')} value={note} onChangeText={setNote} multiline maxLength={safety.appeals.noteMaxChars} testID={`appeal-note-${decisionId}`} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          <Button
            label={w.t('safety.appealSend')}
            onPress={() => void session.queue('appeal.filed', newId('appeal'), { decisionId, ...(note.trim() ? { note: note.trim() } : {}) }).then((ok) => ok && setSent(true))}
            testID={`appeal-send-${decisionId}`}
          />
          <Button label={w.t('common.cancel')} variant="ghost" onPress={() => setOpen(false)} />
        </View>
      </View>
    </Padded>
  );
}
