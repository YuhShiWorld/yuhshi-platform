/** "People can find me by name" (owner, 2026-12-24), in Settings › Safety: on at the start; the server decides who is found. */
import { useEffect, useState } from 'react';
import { Check, Text } from '@yuhshi/ui';
import { useApp } from '../context';

export function FindMe() {
  const { w, session } = useApp();
  const [on, setOn] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void session.api.get<{ on: boolean }>('/v1/me/findable').then((r) => (r.ok ? setOn(r.data.on) : setFailed(true)));
  }, [session]);
  const change = async (next: boolean) => {
    const was = on;
    if (was === null) return;
    setOn(next);
    const r = await session.api.post<{ on: boolean }>('/v1/me/findable', { on: next });
    setFailed(!r.ok);
    setOn(r.ok ? r.data.on : was);
  };
  // Never shown as on or off before the server has said which.
  if (on === null) return failed ? <Text variant="body.secondary" tone="secondary" testID="find-me-offline">{`${w.t('search.findMe')}. ${w.t('search.findMeOffline')}`}</Text> : null;
  return <Check label={w.t('search.findMe')} hint={w.t(failed ? 'search.findMeOffline' : 'search.findMeHint')} checked={on ?? false} onChange={(x) => void change(x)} testID="find-me" />;
}
