/**
 * Signing out never throws work away silently (L15): the person sees what has not been sent and chooses
 * to send it first, keep it locked (sealed with their key) for their next sign-in, or discard it.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import type { DraftChoice, SignOutCheck, WaitingChoice } from '@yuhshi/sync';
import { Banner, Button, Choice, Text, Waiting } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import type { Navigate } from './Shell';

export function SignOut({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [check, setCheck] = useState<SignOutCheck | null>(null);
  const [waiting, setWaiting] = useState<WaitingChoice | null>(null);
  const [drafts, setDrafts] = useState<DraftChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void session.checkSignOut().then(setCheck);
  }, [session, snap.outbox]);

  if (!check) return <Page testID="sign-out"><Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} /></Page>;

  const ready = (!check.waiting || waiting) && (!check.drafts || drafts);
  async function go() {
    setBusy(true);
    setNotice(null);
    const r = await session.signOut({ ...(waiting ? { waiting } : {}), ...(drafts ? { drafts } : {}) });
    setBusy(false);
    if (!r.ok) setNotice(r.reason === 'offline' ? w.t('signOut.needsConnection') : r.reason === 'still-waiting' ? w.t('signOut.stillWaiting') : w.t('common.somethingWrong'));
  }

  return (
    <Page testID="sign-out">
      {!check.waiting && !check.drafts ? (
        <Padded>
          <Text variant="body.primary">{w.t('signOut.allSent')}</Text>
        </Padded>
      ) : null}
      {check.waiting ? (
        <Section title={w.t('signOut.waitingQuestion')} hint={w.tn('sync.waiting', check.waiting)}>
          <Choice<WaitingChoice> order={{ fixed: 'pairs' }} layout="list"
            label={w.t('signOut.waitingQuestion')}
            value={waiting}
            onChange={setWaiting}
            testID="waiting-choice"
            options={[
              { value: 'send-first', label: w.t('signOut.sendFirst') },
              { value: 'keep-locked', label: w.t('signOut.keepLocked'), hint: w.t('signOut.keepLockedHint') },
              { value: 'discard', label: w.t('signOut.discard') },
            ]}
          />
        </Section>
      ) : null}
      {check.drafts ? (
        <Section title={w.t('signOut.draftsQuestion')}>
          <Choice<DraftChoice> order={{ fixed: 'pairs' }} layout="list"
            label={w.t('signOut.draftsQuestion')}
            value={drafts}
            onChange={setDrafts}
            testID="drafts-choice"
            options={[
              { value: 'keep', label: w.t('signOut.keepDrafts') },
              { value: 'clear', label: w.t('signOut.clearDrafts') },
            ]}
          />
        </Section>
      ) : null}
      <Padded>
        {notice ? <Banner tone="warning" icon="weak-connection" message={notice} /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          <Button
            variant="destructive"
            label={busy && waiting === 'send-first' ? w.t('signOut.sending') : w.t('signOut.confirm')}
            loading={busy}
            needs={[!!check.waiting && !waiting && { say: w.t('need.chooseOne'), field: 'waiting-choice' }, !!check.drafts && !drafts && { say: w.t('need.chooseOne'), field: 'drafts-choice' }]}
            onPress={() => void go()}
            testID="confirm-sign-out"
          />
          <Button variant="ghost" label={w.t('common.cancel')} onPress={nav.back} />
        </View>
      </Padded>
    </Page>
  );
}
