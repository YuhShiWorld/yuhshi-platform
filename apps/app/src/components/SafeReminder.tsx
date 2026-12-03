/**
 * "Keep your account safe" reminders after Do later (Sign-Up and Sign-In Framework): a card on the profile from day
 * 3 until dismissed, and a gentle in-app notice at 14 and 30 days, then every 60 days. "Remind me in 90 days" snoozes
 * both. Never shown in an exchange, in Help, or on a safety screen: only the profile and the tab homes mount it.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, Button } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded } from './Chrome';

interface Reminder { reminder: { card: boolean; notify: boolean }; missing: Array<'email' | 'phone'> }

export function SafeReminder({ where, onOpen }: { where: 'card' | 'notify'; onOpen: () => void }) {
  const { w, session } = useApp();
  const [r, setR] = useState<Reminder | null>(null);
  useEffect(() => {
    let live = true;
    void session.api.get<Reminder>('/v1/me/security').then((x) => live && x.ok && setR(x.data));
    return () => {
      live = false;
    };
  }, [session]);
  const shown = r && r.missing.length > 0 && (where === 'card' ? r.reminder.card : r.reminder.notify);
  // A notice counts as seen once shown, so it does not come back until the next point (14, 30, then every 60 days).
  useEffect(() => {
    if (shown && where === 'notify') void session.api.post('/v1/me/security/reminder', { what: 'notified' });
  }, [shown, where, session]);
  if (!shown || !r) return null;
  const hide = (what: 'snooze' | 'card-dismissed') => {
    setR(null);
    void session.api.post('/v1/me/security/reminder', { what });
  };
  return (
    <Padded>
      <View style={{ gap: space.sm, paddingBlock: space.sm }} testID={`safe-reminder-${where}`}>
        <Banner
          tone="info"
          icon="safety"
          message={r.missing.includes('phone') ? w.t('safe.addPhone') : w.t('safe.addEmail')}
          action={{ label: r.missing.includes('phone') ? w.t('security.fix.add-phone') : w.t('security.fix.add-email'), onPress: onOpen }}
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          <Button size="sm" variant="ghost" label={w.t('safe.snooze')} onPress={() => hide('snooze')} testID="safe-snooze" />
          {where === 'card' ? <Button size="sm" variant="ghost" label={w.t('safe.dismiss')} onPress={() => hide('card-dismissed')} testID="safe-dismiss" /> : null}
        </View>
      </View>
    </Padded>
  );
}
