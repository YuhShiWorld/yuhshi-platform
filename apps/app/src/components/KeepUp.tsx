/**
 * The Keep up pill: one part wherever a person is shown over video, so it looks and works the same everywhere: on a
 * YuhGlint, and in every call (YuhHop, YuhPub, YuhGo, G-YuhGo; owner, 2026-12-10: "you can Keep up with the other user
 * or users during YuhHop, YuhPub, YuhGo, G-YuhGo call"). Keeping up is private, works offline (queued) and never tells
 * the other person; a block ends it.
 */
import { useState } from 'react';
import { PassThroughPill } from '@yuhshi/ui';
import { useApp } from '../context';

export function KeepUpPill({ userId, name, value, onChange, testID = 'keep-up' }: { userId: string; name: string; /** Given where the screen also changes it elsewhere (More). */ value?: boolean; onChange?: (on: boolean) => void; testID?: string }) {
  const { w, session, snap } = useApp();
  const [own, setOwn] = useState(false);
  const keeping = value ?? own;
  const me = snap.me?.userId ?? '';
  const toggle = () => {
    const on = !keeping;
    setOwn(on);
    onChange?.(on);
    void session.queue(on ? 'keep_up.started' : 'keep_up.stopped', me, { creator: userId }, 'essential');
  };
  // The same pill as Add sound on the ＋ camera (owner, 2026-12-11), so every pass-through screen has one pill.
  return (
    <PassThroughPill
      icon={keeping ? 'check' : 'add'}
      label={keeping ? w.t('video.rail.keeping') : w.t('video.rail.keepUp')}
      accessibilityLabel={keeping ? w.t('video.keepingUpName', { name }) : w.t('video.keepUpWith', { name })}
      selected={keeping}
      onPress={toggle}
      testID={testID}
    />
  );
}
