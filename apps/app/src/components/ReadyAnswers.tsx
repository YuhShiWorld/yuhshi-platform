/** Which ready answers a message alert offers (NOTICE 120; registers/push.v1.json actions.answers). None: no buttons. */
import { useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { ANSWERS, readyOf, type AnswerAction } from '@yuhshi/registers/push';
import { space } from '@yuhshi/tokens';
import { Check, Row, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';

export function ReadyAnswers({ value, onChange }: { value: readonly AnswerAction[]; onChange: (to: AnswerAction[]) => void }) {
  const { w } = useApp();
  const [open, setOpen] = useState(false);
  const say = (a: AnswerAction) => w.t(`chat.ready.${readyOf(a)}` as WordKey);
  return (
    <>
      <Row icon="text" title={w.t('ready.title')} detail={value.length ? value.map(say).join(' · ') : w.t('ready.none')} onPress={() => setOpen(true)} testID="push-ready" />
      {open ? (
        <AppSheet open title={w.t('ready.title')} onClose={() => setOpen(false)} testID="ready-sheet">
          <View style={{ gap: space.sm, paddingBottom: space.md }}>
            <Text variant="body.secondary" tone="secondary">{w.t('ready.body')}</Text>
            {ANSWERS.map((a) => <Check key={a} label={say(a)} checked={value.includes(a)} onChange={(on) => onChange(ANSWERS.filter((x) => (x === a ? on : value.includes(x))))} testID={`ready-${readyOf(a)}`} />)}
            <Text variant="meta.footnote" tone="secondary">{w.t('ready.note')}</Text>
          </View>
        </AppSheet>
      ) : null}
    </>
  );
}
