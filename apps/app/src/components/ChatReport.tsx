/**
 * Report one message: why, and whether to block too. It leaves your chat at once; the safety team reads that message
 * and the few around it, and nothing else (registers/chat.v1.json reported).
 */
import { useState } from 'react';
import { View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { useOnce } from '../use-once';
import { needChoice } from '../needs';

type ReasonId = (typeof safety.reasons)[number]['id'];

export function ReportMessage({ start = null, messageId, userId, name, onClose }: { /** Kind Words already knows the rule: that reason is chosen, and can be changed. */ start?: string | null; messageId: string; userId: string; name: string; onClose: (done: boolean) => void }) {
  const { w, session, snap } = useApp();
  const once = useOnce();
  const [reason, setReason] = useState<ReasonId | null>(start as ReasonId | null);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [done, setDone] = useState<'sent' | 'saved' | null>(null);
  const [full, setFull] = useState(false);
  const send = () => once('send', async () => {
    if (!reason) return;
    const ok = await session.queue('report.filed', newId('report'), { subjectKind: 'message', subjectId: messageId, userId, reason, alsoBlock });
    if (!ok) return setFull(true);
    setDone(snap.connection === 'offline' ? 'saved' : 'sent');
  });
  return (
    <AppSheet
      open
      title={w.t('safety.why')}
      onClose={() => onClose(done !== null)}
      footer={done ? undefined : <Button fullWidth label={w.t('safety.send')} needs={[needChoice(w, reason, { label: w.t('chat.reportPerson', { name }), field: 'chat-report-reason' })]} onPress={() => void send()} testID="chat-report-send" />}
      testID="chat-report"
    >
      {done ? (
        <View style={{ gap: space.lg }}>
          <Banner tone="success" icon={done === 'sent' ? 'check' : 'saved-locally'} message={w.t(done === 'sent' ? 'safety.sent' : 'safety.sentOffline')} testID="chat-report-sent" />
          <Button variant="secondary" label={w.t('common.close')} onPress={() => onClose(true)} testID="chat-report-close" />
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          <Choice
            order={{ fixed: 'scale' }}
            layout="list"
            label={w.t('chat.reportPerson', { name })}
            value={reason}
            onChange={(r: ReasonId) => setReason(r)}
            options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey), hint: w.t(`safety.hint.${r.id}` as WordKey) }))}
            testID="chat-report-reason"
            flush
          />
          <Check label={w.t('safety.alsoBlock')} hint={w.t('safety.alsoBlockHint')} checked={alsoBlock} onChange={setAlsoBlock} testID="chat-report-block" flush />
          <Text variant="meta.footnote" tone="secondary">{w.t('chat.reportHint')}</Text>
          {full ? <Banner tone="warning" icon="storage" message={w.t('safety.phoneFull')} /> : null}
        </View>
      )}
    </AppSheet>
  );
}
