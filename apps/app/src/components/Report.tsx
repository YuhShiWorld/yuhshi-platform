/**
 * The one Report form (W4.2, Master Blueprint Part XVIII; owner, 2026-12-11). Used by Report someone in Safety and by
 * Report on content. From content it first asks who: the creator (filled in) or somebody else taking part, named by
 * @username. Only people taking part in that content can be reported from it (registers/safety.v1.json fromContent);
 * anyone else is reported from Report someone in Safety. The server checks again whatever this form showed.
 * Reports are saved on the phone first and sent when it connects, so they work offline.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { newId, type ReportFrom } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { reportReason, safety } from '@yuhshi/registers';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, HandleField, Row, Text, TextField, handleText } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import type { Navigate } from '../screens/Shell';

type ReasonId = (typeof safety.reasons)[number]['id'];

/** Someone taking part in the content, as the content already shows them. */
export interface ReportPerson {
  userId: string;
  username: string | null;
  name: string;
}

/**
 * Where the report is made from. `creator`: content with a creator asks who first (the creator or somebody else).
 * `only`: content with one other person in it (a YuhShi) names them and asks nothing.
 */
export interface ReportAbout {
  from: ReportFrom;
  creator?: ReportPerson | null;
  only?: ReportPerson | null;
}

type Who = 'creator' | 'someone';

export function ReportForm({ nav, about, onDone, onCancel, testID = 'report' }: { nav: Navigate; about?: ReportAbout; onDone?: () => void; onCancel: () => void; testID?: string }) {
  const { w, session, snap } = useApp();
  const asks = Boolean(about?.creator) && (safety.fromContent.askWho as string[]).includes(about!.from.kind);
  const [who, setWho] = useState<Who | null>(asks ? null : about?.only ? 'creator' : 'someone');
  const [username, setUsername] = useState('');
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [errors, setErrors] = useState<{ who?: string; why?: string; note?: string }>({});
  const [elsewhere, setElsewhere] = useState(false);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<null | 'sent' | 'saved'>(null);
  const [full, setFull] = useState(false);
  const offline = snap.connection === 'offline';
  const inSheet = Boolean(onDone);
  const chosen = reason ? reportReason(reason) : undefined;
  // The person filled in: the creator, or the one other person in a YuhShi.
  const named = who === 'creator' ? (about?.creator ?? about?.only ?? null) : null;
  const where = about?.from.kind === 'exchange' ? w.t('report.inExchange') : about?.from.kind === 'meet' ? w.t('report.inMeet') : w.t('report.inVideo');

  async function send() {
    const typed = username.trim().replace(/^@/, '');
    const next = {
      ...(named || typed.length >= 3 ? {} : { who: w.t('safety.chooseWho') }),
      ...(reason ? {} : { why: w.t('safety.chooseWhy') }),
      ...(note.length <= safety.noteMaxChars ? {} : { note: w.t('safety.noteHint') }),
    };
    setErrors(next);
    setElsewhere(false);
    if (next.who || next.why || next.note) return;
    // Somebody else from a video: say at once when they aren't taking part. Offline, the server says so later.
    if (!named && about?.from.kind === 'post' && !offline) {
      setSending(true);
      const r = await session.api.get<{ taking: boolean }>(`/v1/videos/${about.from.id}/taking-part?username=${encodeURIComponent(typed)}`);
      setSending(false);
      if (r.ok && !r.data.taking) {
        setErrors({ who: w.t('report.notTakingPart', { name: handleText(typed) }) });
        setElsewhere(true);
        return;
      }
    }
    const subject = named
      ? about!.creator && about!.from.kind === 'post'
        ? { subjectKind: 'post', subjectId: about!.from.id, userId: named.userId }
        : { subjectKind: 'person', userId: named.userId }
      : { subjectKind: 'person', username: typed };
    const ok = await session.queue('report.filed', newId('report'), {
      ...subject,
      reason,
      ...(note.trim() ? { note: note.trim() } : {}),
      alsoBlock,
      ...(about ? { from: about.from } : {}),
    });
    if (!ok) return setFull(true);
    setDone(offline ? 'saved' : 'sent');
  }

  if (done) {
    return (
      <View style={{ gap: space.lg }} testID={`${testID}-done`}>
        <Banner tone="success" icon={done === 'sent' ? 'check' : 'saved-locally'} message={w.t(done === 'sent' ? 'safety.sent' : 'safety.sentOffline')} testID="report-sent" />
        <Button label={w.t(onDone ? 'common.close' : 'common.back')} variant="secondary" onPress={onDone ?? onCancel} testID="report-done-close" />
      </View>
    );
  }

  const reasons = (
    <Choice order={{ fixed: 'scale' }}
      layout="list"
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
  );
  // Already in a sheet over the content: the reasons take its place instead of a second sheet on top.
  if (inSheet && picking) {
    return (
      <View style={{ gap: space.md }} testID="report-reasons">
        {reasons}
        <Button size="sm" variant="ghost" label={w.t('common.back')} onPress={() => setPicking(false)} testID="report-reasons-back" />
      </View>
    );
  }

  // From content with a creator: who first (owner, 2026-12-11: "it should automatically pop up asking").
  if (who === null && about?.creator) {
    const c = about.creator;
    return (
      <View style={{ gap: space.md }} testID={`${testID}-who`}>
        <Choice order={{ fixed: 'pairs' }}
          layout="list"
          label={w.t('safety.who')}
          value={null}
          onChange={(v: Who) => setWho(v)}
          options={[
            { value: 'creator', label: c.username ? handleText(c.username) : c.name, hint: w.t('report.creatorHint') },
            { value: 'someone', label: w.t('report.someoneElse'), hint: w.t('report.someoneElseHint') },
          ]}
          testID="report-who"
          flush
        />
        <Text variant="meta.footnote" tone="secondary">{w.t('report.onlyTakingPart')}</Text>
      </View>
    );
  }

  return (
    <View style={{ gap: space.lg }} testID={testID}>
      {named ? (
        <View style={{ gap: space.xs }}>
          <Text variant="label.control">{w.t('safety.who')}</Text>
          <Row
            icon="profile"
            title={named.username ? handleText(named.username) : named.name}
            detail={about?.creator ? w.t('report.creatorHint') : where}
            {...(asks ? { onPress: () => setWho(null), trailing: <Text variant="label.control" tone="secondary">{w.t('report.change')}</Text> } : {})}
            testID="report-named"
          />
        </View>
      ) : (
        <View style={{ gap: space.sm }}>
          <HandleField
            label={w.t('safety.who')}
            hint={about ? w.t('report.takingPartHint') : undefined}
            value={username}
            onChangeText={(t) => {
              setUsername(t);
              if (elsewhere) setElsewhere(false);
            }}
            status={errors.who ? { state: 'problem', message: errors.who } : { state: 'idle' }}
            testID="report-username"
          />
          {elsewhere ? (
            // Anyone not taking part is reported from Report someone in Safety (owner, 2026-12-11).
            <Button size="sm" variant="secondary" icon="report" label={w.t('safety.report')} onPress={() => nav.open('settings.safety.report')} testID="report-elsewhere" />
          ) : null}
          {asks ? <Button size="sm" variant="ghost" label={w.t('report.change')} onPress={() => setWho(null)} testID="report-change" /> : null}
        </View>
      )}
      {/* The reasons open in a sheet (owner 2026-12-03), so the form stays short and Send stays near. */}
      <View style={{ gap: space.xs }}>
        <Text variant="label.control">{w.t('safety.why')}</Text>
        <Row icon="report" title={reason ? w.t(`safety.reason.${reason}` as WordKey) : w.t('safety.chooseReason')} detail={reason ? w.t(`safety.hint.${reason}` as WordKey) : undefined} onPress={() => setPicking(true)} testID="report-why" />
      </View>
      {inSheet ? null : (
        <AppSheet open={picking} title={w.t('safety.why')} onClose={() => setPicking(false)} testID="report-reasons">
          {reasons}
        </AppSheet>
      )}
      {errors.why ? <Banner tone="warning" icon="failed" message={errors.why} testID="report-why-error" /> : null}
      {chosen?.queue === 'urgent' ? <Banner tone="info" icon="safety" message={w.t('safety.urgentNote')} testID="report-urgent" /> : null}
      {reason === 'self-harm' || reason === 'threat' ? (
        <Banner tone="error" icon="safety" message={w.t('safety.helpBanner')} action={{ label: w.t('help.title'), onPress: () => nav.open('settings.safety.help') }} testID="report-help" />
      ) : null}
      <TextField label={w.t('safety.note')} hint={w.t('safety.noteHint')} error={errors.note} value={note} onChangeText={setNote} multiline maxLength={safety.noteMaxChars} testID="report-note" />
      {/* One tick box that says what it does, as on the Now call report (owner, 2026-12-11: "The On and Off is for what?"). */}
      <Check label={w.t('safety.alsoBlock')} hint={w.t('safety.alsoBlockHint')} checked={alsoBlock} onChange={setAlsoBlock} testID="report-block" flush />
      {full ? <Banner tone="warning" icon="storage" message={w.t('safety.phoneFull')} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        <Button label={w.t('safety.send')} loading={sending} onPress={() => void send()} testID="report-send" />
        <Button label={w.t('common.cancel')} variant="ghost" onPress={onCancel} testID="report-cancel" />
      </View>
    </View>
  );
}

/** Report on content, in the shared sheet over it. */
export function ReportSheet({ nav, about, open, onClose, layer, testID = 'report-sheet' }: { nav: Navigate; about: ReportAbout; open: boolean; onClose: () => void; layer?: 'modal' | 'overlay'; testID?: string }) {
  const { w } = useApp();
  return (
    <AppSheet open={open} title={w.t('video.report')} onClose={onClose} {...(layer ? { layer } : {})} testID={testID}>
      {open ? <ReportForm nav={nav} about={about} onDone={onClose} onCancel={onClose} testID="report-content" /> : null}
    </AppSheet>
  );
}
