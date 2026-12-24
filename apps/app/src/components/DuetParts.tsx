/** YuhDuet's small parts for other screens (registers/duets.v1.json): the switch on a video, whose video came first, and its words in YuhStudio. */
import { useState } from 'react';
import { Pressable } from 'react-native';
import { duets as D } from '@yuhshi/registers/duets';
import { cinemaFor, space, touchTarget } from '@yuhshi/tokens';
import { Banner, Check, handleText, Row, Text, useOnVideoShadow } from '@yuhshi/ui';
import { useApp } from '../context';
import { openDuet, type DuetWithView } from '../duet-bus';
import { isolate } from '../text-breaks';
import { requestWatch } from '../viewer-bus';

const cinema = cinemaFor('dark');
/** A YuhGlint that shows only its creator can have YuhDuets; the server checks the same. */
export const mayAllowDuets = (v: { format: string; card?: unknown; source?: unknown }): boolean => D.formats.includes(v.format) && !v.card && !v.source;
const nameFor = (w: ReturnType<typeof useApp>['w'], p: { username: string | null; displayName: string | null }) => (p.username ? handleText(p.username) : isolate(p.displayName ?? w.t('video.someone')));

/** Let people make YuhDuets with this video: off until its creator turns it on. */
export function DuetSwitch({ id, on: first }: { id: string; on: boolean }) {
  const { w, session } = useApp();
  const [on, setOn] = useState(first);
  const [note, setNote] = useState<string | null>(null);
  return (
    <>
      <Check
        flush
        label={w.t('duet.allow')}
        hint={w.t('duet.allowHint')}
        checked={on}
        onChange={async (to) => {
          setOn(to);
          setNote(null);
          const r = await session.api.post(`/v1/me/videos/${id}/duets`, { on: to });
          if (!r.ok) {
            setOn(!to);
            setNote(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
          }
        }}
        testID={`mine-duets-${id}`}
      />
      {note ? <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
    </>
  );
}

/** Under the name on a YuhDuet: whose video came first. A tap plays it. */
export function DuetWith({ first }: { first: DuetWithView }) {
  const { w } = useApp();
  const shadow = useOnVideoShadow();
  return (
    <Pressable accessibilityRole="button" accessibilityHint={w.t('duet.openFirst')} onPress={() => requestWatch({ kind: 'video', id: first.id })} hitSlop={space.xs} style={({ pressed }) => ({ alignSelf: 'flex-start', maxWidth: '100%', minHeight: touchTarget.min, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })} testID="video-duet-with">
      <Text variant="body.secondary" color={cinema.ink} style={[{ fontWeight: '700' }, shadow.text]}>{w.t('duet.withName', { name: nameFor(w, first) })}</Text>
    </Pressable>
  );
}

/** In a video's More: make a YuhDuet with it, or go to the first video of one. */
export function DuetRows({ id, open, first, onClose }: { id: string; open: boolean; first: DuetWithView | null; onClose: () => void }) {
  const { w } = useApp();
  return (
    <>
      {open ? <Row icon="split" title={w.t('duet.make')} detail={w.t('duet.makeHint')} onPress={() => { onClose(); openDuet(id); }} testID="video-duet" /> : null}
      {first ? <Row icon="video" title={w.t('duet.firstBy', { name: nameFor(w, first) })} onPress={() => { onClose(); requestWatch({ kind: 'video', id: first.id }); }} testID="video-duet-first" /> : null}
    </>
  );
}

/** On YuhStudio's post screen: who sees it first. */
export function DuetNote({ name }: { name: string }) {
  const { w } = useApp();
  return <Banner tone="info" icon="split" message={w.t('duet.postNote', { name })} testID="post-duet" />;
}
