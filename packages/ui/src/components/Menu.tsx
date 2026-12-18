import { Children, isValidElement, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { PixelRatio, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { letterOf, menuSort, MENU, type FixedReason } from '@yuhshi/registers/menu-order';
import { radius, space, touchTarget } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { Button } from './Button';
import { Text } from './Text';

/**
 * Menu order (owner, 2026-12-18, LOCKED "menu-order"): every menu is A–Z by the words the reader sees, in the reader's
 * language, worked out on the device (so offline too). Groups keep their designed order; items inside each are A–Z. A
 * menu keeps a designed order only with a recorded reason (registers/menus.v1.json).
 */
export type MenuOrder = 'az' | { fixed: FixedReason };

/** Sorts menu items for the reader: your own first where asked, safety and leaving last, A–Z in between. */
export function useMenuSort() {
  const { lang } = useTheme();
  return <T,>(items: ReadonlyArray<T>, label: (t: T) => string, opts?: { first?: (t: T) => boolean; last?: (t: T) => boolean }) => menuSort(items, label, lang, opts);
}

type Titled = { title?: unknown; label?: unknown; danger?: boolean; leaving?: boolean };

/**
 * A group of rows in a menu (Settings, More, a person's card): the rows are sorted A–Z by their titles when the group
 * first shows, and never reshuffle under the finger while it stays open. Risky rows (`danger`) and leaving rows
 * (`leaving`: Sign out, Leave) sit last, A–Z among themselves. `order={{ fixed: reason }}` keeps the order as written.
 */
export function MenuGroup({ children, order = 'az', testID }: { children: ReactNode; order?: MenuOrder; testID?: string }) {
  const { lang } = useTheme();
  const items = Children.toArray(children).filter(isValidElement) as ReactElement<Titled>[];
  // A row wrapped for a test hook (a View round one Row) sorts by the row inside it.
  const inner = (e: ReactElement<Titled & { children?: ReactNode }>): ReactElement<Titled> => (e.props.title === undefined && e.props.label === undefined && isValidElement(e.props.children) ? inner(e.props.children as ReactElement<Titled & { children?: ReactNode }>) : e);
  const words = (e: ReactElement<Titled>) => String(inner(e).props.title ?? inner(e).props.label ?? '');
  const key = items.map((e) => `${e.key}:${words(e)}`).join('|');
  // Sorted when it first shows with these items; a label changing while open never moves a row.
  const kept = useRef<{ set: string; order: string[] } | null>(null);
  const sorted = useMemo(() => {
    if (order !== 'az') return items;
    const ids = items.map((e) => String(e.key));
    const sameSet = kept.current && kept.current.set === [...ids].sort().join('|');
    if (sameSet) return kept.current!.order.map((k) => items.find((e) => String(e.key) === k)!).filter(Boolean);
    const out = menuSort(items, words, lang, { last: (e) => !!inner(e).props.danger || !!inner(e).props.leaving });
    kept.current = { set: [...ids].sort().join('|'), order: out.map((e) => String(e.key)) };
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, lang, order]);
  return (
    <View testID={testID} {...({ dataSet: { menuOrder: order === 'az' ? 'az' : order.fixed } } as object)}>
      {sorted}
    </View>
  );
}

/** A letter header in a long A–Z list (A, B, C…), so people always know where they are; pinned while scrolling on the web. */
export function LetterHeader({ letter, testID }: { letter: string; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="header"
      style={[{ paddingHorizontal: space.md, paddingVertical: space.xxs, backgroundColor: colors.background.main }, Platform.OS === 'web' ? ({ position: 'sticky', top: 0, zIndex: 1 } as object) : null]}
      nativeID={testID}
      testID={testID}
    >
      <Text variant="label.control" tone="secondary">{letter}</Text>
    </View>
  );
}

/**
 * The A–Z jump row for lists longer than `MENU.jumpBarFrom` items: the letters that have items, in the reader's own
 * alphabet; a tap goes to that letter. It wraps, so it is never cut off at 200% text or on small screens.
 */
export function JumpBar({ letters, onJump, label, testID = 'jump-bar' }: { letters: readonly string[]; onJump: (letter: string) => void; label: string; testID?: string }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  // Small screens and large text: the letters fold into one "Jump to letter" button (owner's brief, improvement 1).
  const folds = width < 360 || PixelRatio.getFontScale() > 1.3;
  const [open, setOpen] = useState(false);
  if (letters.length < 2) return null;
  if (folds && !open) {
    return (
      <View style={{ paddingHorizontal: space.md, paddingVertical: space.xs, alignItems: 'flex-start' }}>
        <Button size="sm" variant="secondary" icon="search" label={label} onPress={() => setOpen(true)} testID={`${testID}-open`} />
      </View>
    );
  }
  return (
    <View accessibilityRole="toolbar" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xxs, paddingHorizontal: space.md, paddingVertical: space.xs }} testID={testID}>
      {letters.map((l) => (
        <Pressable
          key={l}
          accessibilityRole="link"
          accessibilityLabel={l}
          onPress={() => {
            setOpen(false);
            onJump(l);
          }}
          hitSlop={space.xxs}
          testID={`${testID}-${l}`}
          style={({ pressed }) => ({ minWidth: touchTarget.min - space.md, minHeight: touchTarget.min - space.md, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, backgroundColor: pressed ? colors.background.secondary : 'transparent' })}
        >
          <Text variant="label.control" color={colors.brand.text}>{l}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** The letters a sorted list files under, in order, without repeats. */
export function lettersOf(labels: readonly string[], lang: string): string[] {
  const out: string[] = [];
  for (const l of labels) {
    const x = letterOf(l, lang);
    if (out[out.length - 1] !== x && !out.includes(x)) out.push(x);
  }
  return out;
}

export const MENU_JUMP_FROM = MENU.jumpBarFrom;
/** At most this many pins a menu, the person's own (never YuhShi's). */
export const PIN_MAX = MENU.pinMax;
