/**
 * Speak instead of typing (Master Blueprint 34; rule "speak"): one microphone on every box for ordinary words and in the
 * writing bar. The words are made on the device itself and appear in the box, where they are read and changed like typed
 * ones; nothing is sent until the person sends it, and no sound is kept anywhere. Where a device can't do it, there is
 * no microphone at all. The app gives the voice part (`SpeakProvider`); this file only draws it and writes the words in.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, Pressable, View, type TextInputProps } from 'react-native';
import { brand, iconSize, parts, radius, space } from '@yuhshi/tokens';
import { pressStyle, useReducedMotion } from '../motion';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

/** done: the person or a pause ended it. unheard: nothing was heard. cannot: the device could not do it after all. no: not allowed. */
export type SpeakEnd = 'done' | 'unheard' | 'cannot' | 'no';
export interface SpeakWays {
  speak: string;
  stop: string;
  starting: string;
  listening: string;
  unheard: string;
  cannot: string;
  /** Starts listening; `onWords` gets everything heard so far each time. Returns the way to stop at once. */
  start(o: { onOn: () => void; onWords: (said: string) => void; onEnd: (how: SpeakEnd) => void }): () => void;
}
const Ways = createContext<SpeakWays | null>(null);
/** `ways` is null where the device can't turn speech into words by itself, and while a call has the microphone. */
export const SpeakProvider = ({ ways, children }: { ways: SpeakWays | null; children: ReactNode }) => <Ways.Provider value={ways}>{children}</Ways.Provider>;

/** Boxes for numbers, addresses, names people sign in with, codes and secrets are typed: a voice gets them wrong, or gives them away. */
export function speakable(p: Pick<TextInputProps, 'editable' | 'readOnly' | 'secureTextEntry' | 'keyboardType' | 'inputMode' | 'autoComplete' | 'autoCapitalize'>): boolean {
  if (p.editable === false || p.readOnly || p.secureTextEntry) return false;
  if (p.keyboardType && p.keyboardType !== 'default') return false;
  if (p.inputMode && !['text', 'search'].includes(p.inputMode)) return false;
  if (p.autoCapitalize === 'none' || p.autoCapitalize === 'characters') return false;
  return !p.autoComplete || p.autoComplete === 'off';
}

/** What is in the box with what was said after it, never longer than the box takes. */
export function withSaid(before: string, said: string, max?: number): string {
  const gap = before && said && !/\s$/.test(before) ? ' ' : '';
  const all = `${before}${gap}${said}`;
  return max && all.length > max ? all.slice(0, max).replace(/[\uD800-\uDBFF]$/, '') : all;
}

export interface Speaking {
  can: boolean;
  state: 'off' | 'starting' | 'on';
  toggle: () => void;
  /** Called when the person types, sends or leaves: what they do by hand always wins. */
  stop: () => void;
  note: string | null;
}

export function useSpeakInto({ value, onChangeText, maxLength, off = false }: { value: string; onChangeText?: ((t: string) => void) | undefined; maxLength?: number | undefined; off?: boolean }): Speaking {
  const ways = useContext(Ways);
  const [state, setState] = useState<Speaking['state']>('off');
  const [problem, setProblem] = useState<string | null>(null);
  const end = useRef<(() => void) | null>(null);
  const now = useRef({ value, onChangeText, maxLength });
  now.current = { value, onChangeText, maxLength };
  const stop = useCallback(() => {
    end.current?.();
    end.current = null;
    setState('off');
    setProblem(null);
  }, []);
  const can = !!ways && !off && !!onChangeText;
  // A box that goes away, or can't be spoken into any more (a call began), lets go of the microphone at once.
  useEffect(() => () => end.current?.(), []);
  useEffect(() => { if (!can && end.current) stop(); }, [can, stop]);
  const toggle = () => {
    if (end.current) return stop();
    if (!ways || !can) return;
    setProblem(null);
    const before = now.current.value;
    let live = true;
    setState('starting');
    const quit = ways.start({
      onOn: () => {
        if (!live) return;
        setState('on');
        AccessibilityInfo.announceForAccessibility(ways.listening);
      },
      onWords: (said) => {
        if (!live) return;
        const next = withSaid(before, said, now.current.maxLength);
        if (next !== now.current.value) now.current.onChangeText?.(next);
      },
      onEnd: (how) => {
        if (!live) return;
        live = false;
        end.current = null;
        setState('off');
        const say = how === 'unheard' ? ways.unheard : how === 'cannot' ? ways.cannot : null;
        setProblem(say);
        if (say) AccessibilityInfo.announceForAccessibility(say);
      },
    });
    if (live) end.current = () => { live = false; quit(); };
  };
  return { can, state, toggle, stop, note: state === 'off' ? problem : state === 'on' ? (ways?.listening ?? null) : (ways?.starting ?? null) };
}

export function SpeakButton({ speaking, what, testID }: { speaking: Speaking; /** The box it writes in, read aloud after Speak. */ what: string; testID?: string | undefined }) {
  const ways = useContext(Ways);
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  if (!ways || !speaking.can) return null;
  const on = speaking.state !== 'off';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${on ? ways.stop : ways.speak}: ${what}`}
      accessibilityState={{ selected: on }}
      onPress={speaking.toggle}
      testID={testID}
      // The box keeps its cursor, and the keyboard its place.
      {...(Platform.OS === 'web' ? ({ onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() } as object) : null)}
      style={({ pressed }) => ({
        width: parts.showHide.touch,
        height: parts.showHide.touch,
        alignItems: 'center',
        justifyContent: 'center',
        ...pressStyle(pressed, reduced, true),
      })}
    >
      {({ pressed }) => (
        // The colour stays clear of the box's own edge; the touch area is the full 44.
        <View style={{ padding: space.xs, borderRadius: radius.full, backgroundColor: on ? colors.selected.fill : pressed ? colors.background.secondary : 'transparent' }}>
          <Icon name="audio" size={iconSize.md} color={on ? colors.brand.text : colors.text.secondary} />
        </View>
      )}
    </Pressable>
  );
}

/** One quiet line while it listens, with the microphone's dot, or what went wrong. Nothing otherwise. */
export function SpeakNote({ speaking, testID }: { speaking: Speaking; testID?: string | undefined }) {
  const ways = useContext(Ways);
  if (!ways || !speaking.note) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }} testID={testID}>
      {speaking.state === 'on' ? <View aria-hidden style={{ width: parts.permission.dot, height: parts.permission.dot, borderRadius: radius.full, backgroundColor: brand.human }} /> : null}
      <Text variant="meta.footnote" tone="secondary" style={{ flexShrink: 1 }}>{speaking.note}</Text>
    </View>
  );
}
