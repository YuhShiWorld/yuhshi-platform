/**
 * The Keep up pill: one part wherever a person is shown over video, so it looks and works the same everywhere: on a
 * YuhGlint, and in every call (YuhHop, YuhPub, YuhGo, G-YuhGo; owner, 2026-12-10: "you can Keep up with the other user
 * or users during YuhHop, YuhPub, YuhGo, G-YuhGo call"). Keeping up is private, works offline (queued) and never tells
 * the other person; a block ends it.
 */
import { useState } from 'react';
import { Pressable } from 'react-native';
import { iconSize, parts, space, touchTarget } from '@yuhshi/tokens';
import { Icon, Text, useCinema } from '@yuhshi/ui';
import { useApp } from '../context';

export function KeepUpPill({ userId, name, value, onChange, testID = 'keep-up' }: { userId: string; name: string; /** Given where the screen also changes it elsewhere (More). */ value?: boolean; onChange?: (on: boolean) => void; testID?: string }) {
  const { w, session, snap } = useApp();
  const cinema = useCinema();
  const [own, setOwn] = useState(false);
  const keeping = value ?? own;
  const me = snap.me?.userId ?? '';
  const toggle = () => {
    const on = !keeping;
    setOwn(on);
    onChange?.(on);
    void session.queue(on ? 'keep_up.started' : 'keep_up.stopped', me, { creator: userId }, 'essential');
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: keeping }}
      accessibilityLabel={keeping ? w.t('video.keepingUpName', { name }) : w.t('video.keepUpWith', { name })}
      onPress={toggle}
      hitSlop={space.xs}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.xxs, minHeight: touchTarget.min - space.sm, paddingHorizontal: parts.chip.paddingInline, borderRadius: parts.chip.radius, backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder, opacity: pressed ? 0.8 : 1 })}
      testID={testID}
    >
      {keeping ? <Icon name="check" size={iconSize.sm} color={cinema.ink} /> : null}
      <Text variant="label.control" color={cinema.ink} style={{ fontWeight: '700' }}>{keeping ? w.t('video.rail.keeping') : w.t('video.rail.keepUp')}</Text>
    </Pressable>
  );
}
