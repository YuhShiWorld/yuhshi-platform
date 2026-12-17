/**
 * The Keep up pill: one part wherever a person is shown over video, so it looks and works the same everywhere: on a
 * YuhGlint, and in every call (YuhHop, YuhPub, YuhGo, G-YuhGo; owner, 2026-12-10: "you can Keep up with the other user
 * or users during YuhHop, YuhPub, YuhGo, G-YuhGo call"). Keeping up is private, works offline (queued) and never tells
 * the other person; a block ends it.
 */
import { useState } from 'react';
import { edits } from '@yuhshi/registers/edits';
import { PassThroughPill } from '@yuhshi/ui';
import { useApp } from '../context';
import { UndoBar, useUndo } from './Undo';

/**
 * Keep up and stopping it, with Undo (owner, 2026-12-17: "Any improvements ... Apply and build all"). Keep up goes
 * through at once. Stopping shows at once but waits a few seconds (the Undo time of every change, `edits.undoSeconds`)
 * with "Stopped keeping up with Kofi · Undo", so a slip of the finger costs nothing; leaving the screen sends it.
 */
export function useKeepUpToggle() {
  const { w, session, snap } = useApp();
  const undo = useUndo(edits.deleting.undoSeconds);
  const me = snap.me?.userId ?? '';
  return {
    /** `set` shows the new state; on Undo it is called again with the old one. */
    toggle: (creator: string, name: string, on: boolean, set: (on: boolean) => void) => {
      set(on);
      if (on) return void session.queue('keep_up.started', me, { creator }, 'essential');
      undo.offer(w.t('video.stoppedKeepingUp', { name }), () => void session.queue('keep_up.stopped', me, { creator }, 'essential'), () => set(true));
    },
    undo,
  };
}

/** The Undo line after stopping Keep up. */
export function KeepUpUndo({ state, testID }: { state: ReturnType<typeof useUndo>; testID: string }) {
  return <UndoBar state={state} testID={testID} />;
}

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
