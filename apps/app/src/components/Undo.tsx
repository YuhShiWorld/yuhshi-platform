/**
 * Undo for a few seconds (owner, 2026-12-09, editing and change rules): Undo send, and Undo after deleting. The action
 * waits for the seconds the register gives; Undo stops it, otherwise it goes ahead. The bar says what is happening,
 * counts down for screen readers once, and never hides anything.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { parts, space } from '@yuhshi/tokens';
import { Button, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';

type Pending = { id: number; message: string; go: () => void | Promise<void>; back?: (() => void) | undefined; until: number };

export function useUndo(seconds: number) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [, tick] = useState(0);
  const counter = useRef(0);
  const ref = useRef<Pending | null>(null);
  ref.current = pending;
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    const done = setTimeout(() => {
      if (ref.current?.id === pending.id) {
        void pending.go();
        setPending(null);
      }
    }, pending.until - Date.now());
    return () => {
      clearInterval(t);
      clearTimeout(done);
    };
  }, [pending]);
  // Leaving the screen does what was asked: only Undo stops it.
  useEffect(() => () => void ref.current?.go(), []);
  return {
    /** `back` puts things as they were when Undo is pressed (the words back in the box). */
    offer: (message: string, go: () => void | Promise<void>, back?: () => void) => {
      if (ref.current) void ref.current.go();
      setPending({ id: ++counter.current, message, go, back, until: Date.now() + seconds * 1000 });
    },
    undo: () => {
      ref.current?.back?.();
      setPending(null);
    },
    pending,
  };
}

export function UndoBar({ state, testID = 'undo-bar' }: { state: ReturnType<typeof useUndo>; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  if (!state.pending) return null;
  const left = Math.max(0, Math.ceil((state.pending.until - Date.now()) / 1000));
  return (
    <View
      accessibilityLiveRegion="polite"
      testID={testID}
      style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, padding: space.sm, borderRadius: parts.notice.radius, backgroundColor: colors.background.secondary }}
    >
      <Text variant="body.secondary" style={{ flex: 1, minWidth: 120 }}>{`${state.pending.message} · ${w.t('undo.seconds', { n: left })}`}</Text>
      <Button size="sm" variant="secondary" icon="undo" label={w.t('undo.undo')} onPress={state.undo} testID={`${testID}-undo`} />
    </View>
  );
}
