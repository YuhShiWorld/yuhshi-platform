import type { ReactNode } from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useEffect, useState } from 'react';
import { cinema, parts, radius, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
import { Text } from './Text';
import { Button } from './Button';

export interface SheetProps {
  open: boolean;
  title: string;
  /** The word for Close in the person's language. */
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  /** Shown fixed under the scrolling content, so the sheet's main action is always in view. */
  footer?: ReactNode;
  /** The screen's safe-area insets (the app passes them; this package has no safe-area dependency). */
  insets?: { top: number; bottom: number };
  testID?: string;
}

/**
 * A pull-up sheet (one styling rule, `parts.sheet`): a title, a Close button and a drag handle; Back, Esc or a tap
 * outside closes it; focus moves into it and back. It grows to the full screen at very large text and does not
 * slide when reduced motion is on. Content scrolls; the footer stays in view.
 */
export function Sheet({ open, title, closeLabel, onClose, children, footer, insets = { top: 0, bottom: 0 }, testID }: SheetProps) {
  const { colors } = useTheme();
  const { height, fontScale } = useWindowDimensions();
  const { edge } = useSpacing();
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled?.().then(setReduced).catch(() => undefined);
  }, []);
  const full = fontScale >= parts.sheet.fullScreenFontScale;
  return (
    <Modal visible={open} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }} testID={testID}>
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundColor: cinema.veil }} />
        <View
          accessibilityViewIsModal
          aria-modal
          role="dialog"
          aria-label={title}
          style={{
            maxHeight: full ? height : height * parts.sheet.maxHeight,
            ...(full ? { height } : {}),
            borderTopLeftRadius: full ? 0 : parts.sheet.radius,
            borderTopRightRadius: full ? 0 : parts.sheet.radius,
            backgroundColor: colors.background.card,
            paddingBottom: insets.bottom + space.sm,
            paddingTop: full ? insets.top : 0,
          }}
          {...({ dataSet: { part: 'sheet' } } as object)}
        >
          {full ? null : (
            <View style={{ alignItems: 'center', paddingTop: space.sm }}>
              <View style={{ width: parts.sheet.handleWidth, height: parts.sheet.handleHeight, borderRadius: radius.full, backgroundColor: colors.border.default }} />
            </View>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingHorizontal: edge, paddingTop: space.sm }}>
            <Text variant="heading.card" style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }} accessibilityRole="header">{title}</Text>
            <Button size="sm" variant="secondary" label={closeLabel} onPress={onClose} testID={testID ? `${testID}-close` : 'sheet-close'} />
          </View>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: edge, paddingVertical: space.lg, gap: parts.sheet.gap }}>{children}</ScrollView>
          {footer ? <View style={{ paddingHorizontal: edge, paddingTop: space.sm, gap: space.sm }}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}
