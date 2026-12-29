import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { letterOf, menuSort } from '@yuhshi/registers/menu-order';
import { findMatches, foldForSearch } from '@yuhshi/registers/find';
import { plainWordsFor } from '@yuhshi/registers/name-words';
import { MatchText } from './MatchText';
import { Button } from './Button';
import { borderWidth, control, iconSize, space, touchTarget, parts } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
import { Text } from './Text';
import { Icon } from './Icon';
import { Segmented } from './Segmented';
import { TextField } from './TextField';
import { KeyboardGroup } from '../keyboard';
import { useFieldNeed } from '../needs';
import { JumpBar, LetterHeader, lettersOf, MENU_JUMP_FROM, PIN_MAX, type MenuOrder } from './Menu';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  /** Language chooser: the option's own language, so screen readers say it correctly. */
  lang?: string;
  /**
   * Honest readiness, shown on the row and never by hiding it (owner, 2026-12-10: "All 122 languages and 247 countries
   * and territories should be listed where applicable even if not yet built"), such as "Not open yet" or "Coming soon".
   */
  status?: string;
  /** Listed but not chooseable yet (an app language still in translation testing); its status says why. */
  disabled?: boolean;
  /** Other words the search finds it by (a code, an English name). */
  keywords?: string;
}

export interface ChoiceProps<T extends string> {
  label: string;
  options: ReadonlyArray<ChoiceOption<T>>;
  value: T | null;
  onChange: (value: T) => void;
  testID?: string;
  /** Inside a padded form: the rows line up with the fields instead of adding their own side padding. */
  flush?: boolean;
  /**
   * How it shows (owner, 2026-12-09: "choices before lists"): 2 to 4 short options become one tab-style row with the
   * chosen option's hint under it; longer lists, and choices whose every hint must be read first (sign-out, recovery,
   * legal and safety forms), stay a list with `layout="list"`. Long lists (5 or more, no hints to read first) drop
   * down (owner, 2026-12-10); `layout="menu"` asks for the drop-down at any length, `layout="full"` keeps every row shown.
   */
  layout?: 'auto' | 'list' | 'menu' | 'full';
  /**
   * The search box of a long drop-down (more than 10 options, `parts.choice.searchFrom`; menu-order): its label, and the words when
   * nothing matches. Every list of places or languages passes it.
   */
  search?: { label: string; empty: (query: string) => string };
  /**
   * Menu order (owner, 2026-12-18, LOCKED): options show A–Z in the reader's language. A choice keeps its designed
   * order only with a recorded reason: `{ fixed: 'scale' }` (sizes, speeds, levels), `'amounts'`, `'pairs'`, `'steps'`…
   */
  order?: MenuOrder;
  /** Your own first, then A–Z (reason "own-first"): the values kept at the top in the order given (your language, your country). */
  first?: readonly T[];
  /** The jump row's name for screen readers ("Jump to letter"), for lists longer than 15. */
  jumpLabel?: string;
}

/** Folds case and accents so "cote" finds "Côte d'Ivoire" and "turkiye" finds "Türkiye" (rule "search"). */
export { foldForSearch };

/**
 * The options a search finds, by the one search rule (rule "search", owner 2026-12-11): names that start with what was
 * typed first, then from two letters names with another word starting with it, then other words (English or native
 * names) and an exact code. Never by letters from the middle of a word.
 */
export function searchChoices<O extends { value: string; label: string; keywords?: string }>(options: ReadonlyArray<O>, query: string): O[] {
  // Yuh names are also found by their plain words from the names register ("groups" finds YuhKin; menu-order).
  return findMatches(options, query, { name: (o) => o.label, also: (o) => [o.keywords, ...plainWordsFor(o.label)], code: (o) => o.value });
}

/** Whether a drop-down opens with a search box: more than 10 options (menu-order, owner 2026-12-18). */
export function choiceHasSearch(count: number): boolean {
  return count >= parts.choice.searchFrom;
}

/** Whether a choice shows as one tab-style row: 2 to 4 options with short names. */
/** Whether a choice drops down: asked for, or 5 or more options with no hint that must be read first. */
export function choiceIsMenu(options: ReadonlyArray<{ label: string; hint?: string; lang?: string }>, layout: ChoiceProps<string>['layout'] = 'auto'): boolean {
  if (layout === 'menu') return true;
  if (layout === 'full' || choiceIsSegmented(options, layout)) return false;
  return options.length >= parts.choice.menuFrom && options.every((o) => !o.hint);
}

export function choiceIsSegmented(options: ReadonlyArray<{ label: string; lang?: string }>, layout: ChoiceProps<string>['layout'] = 'auto'): boolean {
  return layout === 'auto' && options.length >= 2 && options.length <= 4 && options.every((o) => [...o.label].length <= 20 && !o.lang);
}

/** One choice from a short list (radio group): words and a tick, never colour alone. */
export function Choice<T extends string>(props: ChoiceProps<T>) {
  const { colors } = useTheme();
  const { rowInline } = useSpacing();
  // A button tapped too early says so here too, until something is chosen (rule "ready-to-send").
  const needed = useFieldNeed(props.testID);
  if (!needed) return <Chooser {...props} />;
  return (
    <View style={{ gap: space.xs }}>
      <Chooser {...props} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.xs, paddingHorizontal: props.flush ? 0 : rowInline }}>
        <View style={{ paddingTop: space.xxs }}><Icon name="failed" size={iconSize.xs} color={colors.state.error.text} /></View>
        <Text variant={control.hint} color={colors.state.error.text} style={{ flexShrink: 1 }} testID={props.testID ? `${props.testID}-error` : undefined}>{needed}</Text>
      </View>
    </View>
  );
}

function Chooser<T extends string>({ label, options: given, value, onChange, testID, flush = false, layout = 'auto', search: asked, order = 'az', first, jumpLabel }: ChoiceProps<T>) {
  const { colors, rtl, lang, menuWords, menuPins } = useTheme();
  // The person's own pins (up to 3) in long A–Z menus: held down to pin or unpin, shown in their own group first.
  const pinnable = order === 'az' && !!menuPins && !!testID && given.length >= MENU_JUMP_FROM;
  const pins = pinnable ? menuPins!.of(testID!).filter((v) => given.some((o) => o.value === v)) : [];
  const togglePin = (v: T) => {
    if (!pinnable) return;
    const now = pins.includes(v) ? pins.filter((x) => x !== v) : [...pins, v].slice(-PIN_MAX);
    menuPins!.set(testID!, now);
  };
  // Every long menu gets the search, in the reader's words, unless it brings its own.
  const search = asked ?? (menuWords ? { label: menuWords.search, empty: menuWords.empty } : undefined);
  // A–Z for the reader unless fixed for a recorded reason; your own first where given. Sorted once per set of options.
  const firstKey = (first ?? []).join('|');
  const options = useMemo(
    () => (order === 'az' ? menuSort(given, (o) => o.label, lang, first?.length || pins.length ? { first: (o) => (first ?? []).includes(o.value) || pins.includes(o.value) } : {}) : given),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [given, order === 'az', lang, firstKey, pins.join('|')],
  );
  const { rowInline } = useSpacing();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const menu = choiceIsMenu(options, layout);
  const searching = menu && open && !!search && choiceHasSearch(options.length);
  const shown = useMemo(() => (searching ? searchChoices(options, query) : options), [searching, options, query]);
  const fold = () => {
    setOpen(false);
    setQuery('');
  };
  const isTop = (v: T) => !!first?.includes(v) || pins.includes(v);
  // Long A–Z lists (more than 15): letter headers and the jump row; typing a letter on a keyboard jumps to it.
  const listRef = useRef<ComponentRef<typeof View>>(null);
  const long = order === 'az' && shown.length >= MENU_JUMP_FROM && !query.trim();
  const letterAt = useMemo(() => {
    if (!long) return [] as (string | null)[];
    let prev = '';
    return shown.map((o) => {
      if (isTop(o.value)) return null;
      const l = letterOf(o.label, lang);
      if (l === prev) return null;
      prev = l;
      return l;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [long, shown, lang, firstKey]);
  const letters = useMemo(() => (long ? lettersOf(shown.filter((o) => !isTop(o.value)).map((o) => o.label), lang) : []), [long, shown, lang, firstKey, pins.join('|')]);
  const jump = (l: string) => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || !testID) return;
    const el = document.querySelector(`[data-testid="${testID}-letter-${l}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'start' });
    const next = el?.nextElementSibling as HTMLElement | null;
    next?.focus?.();
  };
  const jumpRef = useRef(jump);
  jumpRef.current = jump;
  useEffect(() => {
    if (!long || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // The edge of the list (Left, or Right when reading right to left) opens the letters: a TV remote's left edge,
      // or the arrow keys on a computer (menu-order, improvement 14). The first letter takes the focus.
      if ((e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) && testID && t && t.closest?.(`[data-testid="${testID}"]`)) {
        const fold = document.querySelector(`[data-testid="${testID}-jump-open"]`) as HTMLElement | null;
        fold?.click();
        e.preventDefault();
        setTimeout(() => (document.querySelector(`[data-testid="${testID}-jump"] [role="link"]`) as HTMLElement | null)?.focus(), 0);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || (t && /^(input|textarea|select)$/i.test(t.tagName))) return;
      const l = e.key.toLocaleUpperCase(lang);
      if (letters.includes(l)) jumpRef.current(l);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [long, letters, lang, rtl, testID]);
  // The field with the current choice. Closed, its chevron points down and tapping opens the list in place; open, it
  // stays on top with the chevron pointing up, so the list can always be folded back without choosing (owner, 2026-12-10).
  const chosen = options.find((o) => o.value === value);
  const field = (
    <View style={{ paddingHorizontal: flush ? 0 : rowInline, paddingVertical: space.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        accessibilityLabel={`${label}: ${chosen?.label ?? ''}`}
        onPress={() => (open ? fold() : setOpen(true))}
        testID={testID ? `${testID}-menu` : undefined}
        style={({ pressed }) => ({
          minHeight: control.height,
          borderRadius: control.radius,
          borderWidth: control.borderWidth,
          borderColor: open ? colors.brand.text : colors.border.control,
          paddingHorizontal: control.paddingInline,
          // A long name on two or three lines never touches the edge.
          paddingVertical: space.xs,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          backgroundColor: pressed ? colors.background.secondary : 'transparent',
        })}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="body.primary" {...(chosen?.lang ? { lang: chosen.lang } : {})}>{chosen?.label ?? label}</Text>
          {chosen?.hint ? <Text variant="body.secondary" tone="secondary">{chosen.hint}</Text> : null}
        </View>
        <Icon name={open ? 'collapse' : 'expand'} size={iconSize.md} color={open ? colors.brand.text : colors.text.secondary} />
      </Pressable>
    </View>
  );
  if (menu && !open) return field;
  const pick = (v: T) => {
    onChange(v);
    if (menu) fold();
  };
  if (!menu && choiceIsSegmented(options, layout)) {
    return (
      <View style={{ paddingHorizontal: flush ? 0 : rowInline, paddingVertical: space.xs }}>
        <Segmented label={label} showLabel={false} options={options} value={value} onChange={onChange} testID={testID} />
      </View>
    );
  }
  // The search box and its list are one group, so the list shows under it above the keyboard (rule "keyboard").
  return (
    <KeyboardGroup>
      {menu ? field : null}
      {searching ? (
        <View style={{ paddingHorizontal: flush ? 0 : rowInline, paddingVertical: space.xs }}>
          <TextField label={search.label} value={query} onChangeText={setQuery} autoCorrect={false} autoCapitalize="none" autoFocus testID={testID ? `${testID}-search` : undefined} />
        </View>
      ) : null}
      {searching && !shown.length ? (
        <View style={{ paddingHorizontal: flush ? 0 : rowInline, paddingVertical: space.sm }}>
          <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID={testID ? `${testID}-none` : undefined}>{search.empty(query.trim())}</Text>
          {/* "Hard to find something?" tells YuhShi staff through YuhFeedback (menu-order, improvement 22; B26). */}
          {menuWords?.hardToFind && menuWords.onHardToFind ? (
            <View style={{ alignItems: 'flex-start', paddingTop: space.xs }}>
              <Button size="sm" variant="secondary" icon="mutual-yes" label={menuWords.hardToFind} onPress={() => menuWords.onHardToFind!(testID ?? label, query.trim())} testID={testID ? `${testID}-hard` : undefined} />
            </View>
          ) : null}
        </View>
      ) : null}
    {long ? <JumpBar letters={letters} label={jumpLabel ?? label} onJump={jump} testID={testID ? `${testID}-jump` : 'jump-bar'} /> : null}
    <View ref={listRef} accessibilityRole="radiogroup" accessibilityLabel={label} testID={testID}>
      {shown.map((o, i) => {
        const pinHead = pins.length > 0 && o.value === shown.find((x) => pins.includes(x.value))?.value ? <LetterHeader key="h-pinned" letter={menuWords?.pinned ?? '📌'} testID={testID ? `${testID}-pinned` : undefined} /> : null;
        const header = pinHead ?? (long && order === 'az' && !isTop(o.value) && letterAt[i] ? <LetterHeader key={`h-${letterAt[i]}`} letter={letterAt[i]!} testID={testID ? `${testID}-letter-${letterAt[i]}` : undefined} /> : null);
        const on = o.value === value;
        const said = [o.label, o.hint, o.status].filter(Boolean).join('. ');
        return [
          header,
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled: !!o.disabled }}
            aria-checked={on}
            aria-disabled={o.disabled ? true : undefined}
            disabled={o.disabled}
            accessibilityLabel={said}
            onPress={() => pick(o.value)}
            {...(pinnable
              ? {
                  onLongPress: () => togglePin(o.value),
                  accessibilityActions: [{ name: 'pin', label: pins.includes(o.value) ? (menuWords?.unpin ?? 'Unpin') : (menuWords?.pin ?? 'Pin') }],
                  onAccessibilityAction: () => togglePin(o.value),
                }
              : {})}
            testID={testID ? `${testID}-${o.value}` : undefined}
            style={({ pressed }) => ({
              minHeight: parts.row.minHeight,
              flexDirection: 'row',
              alignItems: 'center',
              gap: parts.row.gap,
              paddingVertical: parts.row.paddingBlock,
              paddingHorizontal: flush ? 0 : rowInline,
              borderBottomWidth: borderWidth.hairline,
              borderBottomColor: colors.border.subtle,
              backgroundColor: pressed ? colors.background.secondary : 'transparent',
            })}
          >
            <View
              style={{
                width: iconSize.md,
                height: iconSize.md,
                borderRadius: iconSize.md / 2,
                borderWidth: borderWidth.control,
                borderColor: on ? colors.brand.fill : colors.border.control,
                backgroundColor: on ? colors.brand.fill : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {on ? <Icon name="check" size={iconSize.sm - space.xs} color={colors.brand.onFill} /> : null}
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
              {/* The name in its own language (screen readers say it right) without turning the row round. */}
              <Text variant="body.primary" tone={o.disabled ? 'secondary' : 'primary'} {...(o.lang ? { lang: o.lang, align: rtl ? 'right' : 'left' } : {})}>{searching && query.trim() ? <MatchText text={o.label} query={query} /> : o.label}</Text>
              {o.hint ? <Text variant="body.secondary" tone="secondary">{o.hint}</Text> : null}
              {/* Under the name, so long names never squeeze at large text or on small phones. */}
              {o.status ? (
                <Text variant="meta.footnote" tone="secondary" testID={testID ? `${testID}-${o.value}-status` : undefined}>
                  {o.status}
                </Text>
              ) : null}
            </View>
          </Pressable>,
        ];
      })}
    </View>
    </KeyboardGroup>
  );
}
