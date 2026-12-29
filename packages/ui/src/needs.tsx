/**
 * Nothing is sent before everything it needs is there, and people are told what is missing and what to do (rule
 * "ready-to-send"; owner, 2026-12-29: "all mandatory conditions must be fulfilled with alerts ... warning, errors
 * attention ... given and what to do"). A button never goes grey without a reason: it takes `needs`, always answers a
 * tap, lists what is missing beside it, and the fields themselves say what to do.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import { AccessibilityInfo, Platform, Pressable, View } from 'react-native';
import { control, iconSize, parts, space, touchTarget } from '@yuhshi/tokens';
import { useTheme } from './theme';
import { Text } from './components/Text';
import { Icon } from './components/Icon';

export interface NeedLine {
  /** What to do, in a full sentence: "Write a name for your item." */
  say: string;
  /** The `testID` of the field it is about: the field shows it too, and a tap on the line goes there. */
  field?: string;
  /** `attention`: something outside the form comes first (the age check, a connection). `error`: put it right here. */
  tone?: 'error' | 'attention';
  /** The button that does what is asked for, for something outside the form. */
  go?: { label: string; onPress: () => void };
}
/** It can go ahead, but there is something to know first: the first tap says it, with a button that goes ahead. */
export interface Warn { title: string; say: string; yes: string }
export type Need = string | NeedLine;
export type Needs = ReadonlyArray<Need | false | null | undefined>;

/** What really is missing, in the order given; the same words are never said twice. */
export function missing(needs: Needs | undefined): NeedLine[] {
  const out: NeedLine[] = [];
  for (const n of needs ?? []) {
    if (!n) continue;
    const line = typeof n === 'string' ? { say: n } : n;
    if (line.say && !out.some((x) => x.say === line.say && x.field === line.field)) out.push(line);
  }
  return out;
}

/* What the fields on the screen are told, by their testID, and how to go to each of them. */
const flags = new Map<string, { by: object; say: string }>();
const fields = new Map<string, () => void>();
const heard = new Set<() => void>();
const tell = () => heard.forEach((f) => f());

function flag(by: object, lines: NeedLine[]): void {
  let changed = false;
  for (const [k, v] of flags) if (v.by === by && !lines.some((l) => l.field === k && l.say === v.say)) changed = flags.delete(k) || changed;
  for (const l of lines) {
    if (!l.field || flags.get(l.field)?.say === l.say) continue;
    flags.set(l.field, { by, say: l.say });
    changed = true;
  }
  if (changed) tell();
}

const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};

/** What a field has to say because a button was tapped too early. */
export function useFieldNeed(testID: string | undefined): string | undefined {
  const read = () => (testID ? flags.get(testID)?.say : undefined);
  return useSyncExternalStore(listen, read, read);
}

/** A field someone can be taken to. */
export function useFieldPlace(testID: string | undefined, box: RefObject<{ focus?: () => void } | null>): void {
  useEffect(() => {
    if (!testID) return;
    const go = () => box.current?.focus?.();
    fields.set(testID, go);
    return () => {
      if (fields.get(testID) === go) fields.delete(testID);
    };
  }, [testID, box]);
}

/** Whether a tap on a line has somewhere to go. */
const canGo = (field: string | undefined): boolean => !!field && (fields.has(field) || Platform.OS === 'web');

/** Goes to a field: into a box to type in, or to whatever else is asked for. */
export function goToField(field: string): void {
  const place = Platform.OS === 'web' && typeof document !== 'undefined'
    ? (document.querySelector(`[data-testid="${field}"], [data-testid="${field}-menu"]`) as HTMLElement | null)
    : null;
  place?.scrollIntoView?.({ block: 'center' });
  const into = fields.get(field);
  if (into) into();
  else (place?.matches('button, [tabindex], [role]') ? place : (place?.querySelector('button, [tabindex], input') as HTMLElement | null))?.focus?.({ preventScroll: true });
}

/** What a button does with its needs: a tap too early asks, everything else goes ahead. */
export function useNeeds(needs: Needs | undefined, act: () => void, warn?: Warn | false | null): { lines: NeedLine[]; first: string | undefined; press: () => void; warned: Warn | null } {
  const { needWords } = useTheme();
  const me = useRef({}).current;
  const all = missing(needs);
  const key = all.map((l) => `${l.field ?? ''}:${l.say}`).join('\n');
  // Asked only after a tap: nothing turns red while someone is still filling a form in for the first time.
  const asked = useRef(false);
  const [, draw] = useDraw();
  const warnedOf = useRef<string | null>(null);
  const now = useRef(all);
  now.current = all;
  useEffect(() => {
    if (!asked.current) return;
    if (!now.current.length) asked.current = false;
    flag(me, now.current);
  }, [key, me]);
  useEffect(() => () => flag(me, []), [me]);
  const press = () => {
    if (!all.length) {
      if (!warn || warnedOf.current === warn.say) return act();
      warnedOf.current = warn.say;
      draw();
      return AccessibilityInfo.announceForAccessibility?.(`${warn.title}. ${warn.say}`);
    }
    asked.current = true;
    flag(me, all);
    draw();
    const said = all.length > 1 ? `${(needWords?.title ?? title)(all.length)}. ${all.map((l) => l.say).join(' ')}` : all[0]!.say;
    AccessibilityInfo.announceForAccessibility?.(said);
    // One thing about one box: straight into it. More than one: the list first, so all of it is seen.
    if (all.length === 1 && all[0]!.field && fields.has(all[0]!.field)) goToField(all[0]!.field);
  };
  return { lines: asked.current ? all : [], first: all[0]?.say, press, warned: !all.length && warn && warnedOf.current === warn.say ? warn : null };
}

const title = (n: number) => `${n} things to put right`;

function useDraw(): [number, () => void] {
  const n = useRef(0);
  const at = useRef<(() => void) | null>(null);
  const sub = useCallback((f: () => void) => {
    at.current = f;
    return () => void (at.current = null);
  }, []);
  const read = () => n.current;
  const v = useSyncExternalStore(sub, read, read);
  return [v, () => { n.current++; at.current?.(); }];
}

/** The lines beside a button: an icon and words, never colour alone; a tap goes to the field or does what is asked for. */
export function NeedsNote({ lines, testID }: { lines: NeedLine[]; testID?: string }) {
  const { colors, needWords } = useTheme();
  if (!lines.length) return null;
  const calm = lines.every((l) => l.tone === 'attention');
  const c = calm ? colors.state.warning : colors.state.error;
  const one = lines.length === 1;
  const inner = lines.map((l, i) => {
    const tone = l.tone === 'attention' ? colors.state.warning : colors.state.error;
    const goes = !one && canGo(l.field);
    const row = (
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.xs, flexShrink: 1, minWidth: 0 }}>
        {one || !calm ? <View style={{ paddingTop: space.xxs }}><Icon name={l.tone === 'attention' ? 'lock' : 'failed'} size={iconSize.xs} color={tone.text} /></View> : null}
        <Text variant={control.hint} color={one ? tone.text : goes ? colors.text.link : colors.text.primary} style={{ flexShrink: 1 }}>{l.say}</Text>
      </View>
    );
    return (
      <View key={`${l.field ?? ''}${l.say}`} style={{ gap: space.xxs, alignItems: 'flex-start' }}>
        {goes ? (
          <Pressable accessibilityRole="link" accessibilityLabel={l.say} onPress={() => goToField(l.field!)} hitSlop={space.xs} style={{ minHeight: touchTarget.min - 2 * space.xs, justifyContent: 'center' }} testID={testID ? `${testID}-need-${i}` : undefined}>{row}</Pressable>
        ) : row}
        {l.go ? (
          <Pressable accessibilityRole="button" onPress={l.go.onPress} hitSlop={space.xs} style={{ minHeight: touchTarget.min - 2 * space.xs, justifyContent: 'center' }} testID={testID ? `${testID}-go` : undefined}>
            <Text variant="label.control" color={colors.text.link}>{l.go.label}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  });
  return (
    <View
      accessibilityLiveRegion="polite"
      role="alert"
      testID={testID ? `${testID}-needs` : undefined}
      style={one ? null : {
        gap: space.xs,
        paddingVertical: parts.notice.paddingBlock,
        paddingHorizontal: parts.notice.paddingInline,
        borderRadius: parts.notice.radius,
        backgroundColor: colors.background.secondary,
        borderStartWidth: parts.notice.accent,
        borderStartColor: c.fill,
      }}
    >
      {one ? null : <Text variant="label.control" color={c.text}>{(needWords?.title ?? title)(lines.length)}</Text>}
      {inner}
    </View>
  );
}

/** Something to know before going ahead, over the button that asks again. */
export function WarnNote({ warn, testID }: { warn: Warn; testID?: string }) {
  const { colors } = useTheme();
  const c = colors.state.warning;
  return (
    <View
      accessibilityLiveRegion="polite"
      testID={testID ? `${testID}-warn` : undefined}
      style={{ gap: space.xs, paddingVertical: parts.notice.paddingBlock, paddingHorizontal: parts.notice.paddingInline, borderRadius: parts.notice.radius, backgroundColor: colors.background.secondary, borderStartWidth: parts.notice.accent, borderStartColor: c.fill }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <Icon name="pending" size={iconSize.sm} color={c.text} />
        <Text variant="label.control" color={c.text} style={{ flexShrink: 1 }}>{warn.title}</Text>
      </View>
      <Text variant="body.secondary">{warn.say}</Text>
    </View>
  );
}
