/** What comes by email once a week, and honestly why it can't yet: no confirmed address, or those emails are off (build session M1). */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Text } from '@yuhshi/ui';
import { useApp } from '../context';

let go: (() => void) | null = null;
/** Settings › Emails, from a sheet without its own way there. */
export function onEmailSettings(open: () => void): () => void {
  go = open;
  return () => {
    if (go === open) go = null;
  };
}

export function LetterNote({ words, onLeave }: { words?: string; onLeave?: () => void }) {
  const { w, session } = useApp();
  const [letter, setLetter] = useState<'on' | 'off' | 'no-email'>('on');
  useEffect(() => void session.api.get<{ letter?: typeof letter }>('/v1/me/push').then((r) => r.ok && r.data.letter && setLetter(r.data.letter)), [session]);
  if (!words && letter === 'on') return null;
  return (
    <View style={{ gap: space.sm, paddingVertical: space.sm, alignItems: 'flex-start' }} testID="letter-note">
      {words ? <Text variant="meta.footnote" tone="secondary">{words}</Text> : null}
      {letter === 'on' ? null : (
        <>
          <Text variant="body.secondary" accessibilityLiveRegion="polite" testID={`letter-note-${letter}`}>{w.t(letter === 'off' ? 'week.emailsOff' : 'week.noEmail')}</Text>
          <Button size="sm" variant="secondary" icon="send" label={w.t('week.openEmails')} onPress={() => { onLeave?.(); go?.(); }} testID="letter-note-open" />
        </>
      )}
    </View>
  );
}
