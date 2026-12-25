/**
 * On a phone a button on an alert opens YuhShi, which does it at once. This says what was done, with Undo for a few
 * seconds, wherever the person is (NOTICE, point 101). A browser says it in the alert's own place (public/alerts.js).
 */
import { useEffect } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { Button, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';

export type Undoing = { id: string; said: string; seconds: number };
export function UndoLine({ now, onUndo, onOver }: { now: Undoing; onUndo: () => void; onOver: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(now.seconds ? w.t('notice.undoFor', { said: now.said, n: String(now.seconds) }) : now.said);
    const t = setTimeout(onOver, (now.seconds || 4) * 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', bottom: parts.navBar.minHeight + space.xl, left: 0, right: 0, alignItems: 'center', paddingHorizontal: space.md }}>
      <View testID="undo-line" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, maxWidth: '100%', paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: parts.notice.radius, borderWidth: borderWidth.control, borderColor: colors.border.control, backgroundColor: colors.background.card }}>
        <Text variant="body.secondary" style={{ flexShrink: 1 }}>{now.said}</Text>
        {now.seconds ? <Button size="sm" variant="secondary" icon="undo" label={w.t('notice.undo')} onPress={onUndo} testID="undo-line-undo" /> : null}
      </View>
    </View>
  );
}
