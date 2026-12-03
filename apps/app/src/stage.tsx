/**
 * The stage: a screen can take the whole app (Premium Fusion's immersive viewing). While something is on the stage
 * the tab bar and top bar step aside; the screen that put it there keeps its state and takes it down again.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { ThemeProvider, useTheme } from '@yuhshi/ui';

let put: ((n: ReactNode | null) => void) | null = null;

export function StageHost({ onOpen }: { onOpen?: (open: boolean) => void }) {
  const [node, setNode] = useState<ReactNode | null>(null);
  const open = node !== null;
  useEffect(() => {
    put = setNode;
    return () => {
      put = null;
    };
  }, []);
  useEffect(() => onOpen?.(open), [open, onOpen]);
  const { rtl } = useTheme();
  if (!open) return null;
  // The stage is always cinematic: the dark theme inside it, whatever the app's theme, so every part keeps contrast.
  return (
    <ThemeProvider preference="dark" direction={rtl ? 'rtl' : 'ltr'}>
      <View style={StyleSheet.absoluteFill} testID="stage">
        {node}
      </View>
    </ThemeProvider>
  );
}

/** Shows `node` on the stage while it is not null; clears the stage when the screen goes away. */
export function useStage(node: ReactNode | null): void {
  useEffect(() => {
    put?.(node);
  });
  useEffect(() => () => put?.(null), []);
}
