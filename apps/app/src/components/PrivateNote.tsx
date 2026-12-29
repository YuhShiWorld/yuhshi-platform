/** On a private profile, "Everyone" means the people who keep up with you for now: said where it is chosen (registers/profile-modes.v1.json). */
import { useEffect, useState } from 'react';
import { Banner } from '@yuhshi/ui';
import { useApp } from '../context';
import type { MyMode } from '../profile-mode';

export function PrivateNote({ everyone, testID = 'private-note' }: { everyone: boolean; testID?: string }) {
  const { w, session } = useApp();
  const [mode, setMode] = useState<MyMode['mode'] | null>(null);
  useEffect(() => {
    let on = true;
    void session.api.get<MyMode>('/v1/me/profile-mode').then((r) => on && r.ok && setMode(r.data.mode));
    return () => void (on = false);
  }, [session]);
  if (!everyone || !mode) return null;
  const hidden = mode.state === 'hidden';
  return hidden || mode.private ? <Banner tone="info" icon="lock" message={w.t(hidden ? 'pmode.postHidden' : 'pmode.postPrivate')} testID={testID} /> : null;
}
