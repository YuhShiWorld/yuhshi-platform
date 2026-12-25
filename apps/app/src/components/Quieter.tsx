/**
 * "Make it quieter?" (Keep up settings, improvement 9, LOCKED; build session M1): once a month at most, for someone
 * whose notices were left unopened for 60 days. YuhAssist only suggests: one tap chooses, or everything stays as it is.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { applyPreset, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { startSetting } from '@yuhshi/registers/push';
import { parts, space } from '@yuhshi/tokens';
import { Button, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { AssistFace } from './AssistFace';
import { Padded } from './Chrome';
import { setKnown } from './KeepUp';
import { useOnce } from '../use-once';

type Person = { userId: string; displayName: string | null; username: string | null };
const CHOICES = ['live-only', 'weekly', 'quiet'] as const;

export function Quieter() {
  const { w, session, snap, prefs } = useApp();
  const once = useOnce();
  const [person, setPerson] = useState<Person | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    void session.api.get<{ person: Person | null }>('/v1/me/keep-ups/quieter').then((r) => r.ok && setPerson(r.data.person));
  }, [session]);
  if (!person) return null;
  const name = person.displayName ?? (person.username ? `@${person.username}` : w.t('video.someone'));
  const answer = (p: (typeof CHOICES)[number] | null) => once('answer', async () => {
    if (p) {
      const r = await session.api.get<{ settings: { target: string; targetId: string; setting: KeepUpSetting }[] }>('/v1/me/keep-up-settings');
      if (!r.ok) return setDone(w.t('notifications.needsConnection'));
      const was = r.data.settings.find((s) => s.target === 'person' && s.targetId === person.userId)?.setting ?? startSetting(prefs.keepUpStart);
      const setting = applyPreset('person', p, was);
      setKnown('person', person.userId, setting);
      void session.queue('keep_up.settings_set', snap.me?.userId ?? '', { target: 'person', targetId: person.userId, setting }, 'essential');
    }
    void session.api.post('/v1/me/keep-ups/quieter', {});
    if (!p) return setPerson(null);
    setDone(w.t('quieter.done', { name, what: w.t(`keepUpAlerts.${p}` as WordKey) }));
  });
  return (
    <Padded>
      <View style={{ flexDirection: 'row', gap: space.sm, paddingVertical: space.md }} testID="quieter">
        <AssistFace size={parts.chat.face} />
        <View style={{ flex: 1, minWidth: 0, gap: space.sm }}>
          <Text variant="body.primary" style={{ fontWeight: '700' }}>{w.t('quieter.title')}</Text>
          <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID="quieter-words">{done ?? w.t('quieter.body', { name })}</Text>
          {done ? null : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {CHOICES.map((p) => <Button key={p} size="sm" variant="secondary" label={w.t(`keepUpAlerts.${p}` as WordKey)} onPress={() => void answer(p)} testID={`quieter-${p}`} />)}
              <Button size="sm" variant="ghost" label={w.t('quieter.keep')} onPress={() => void answer(null)} testID="quieter-keep" />
            </View>
          )}
        </View>
      </View>
    </Padded>
  );
}
