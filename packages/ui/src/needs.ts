/**
 * What a button still needs before it sends (rule "before-sending"; `@yuhshi/registers/checks`). A button that is given
 * `needs` is never switched off without a word: pressed too early it says what is missing and what to do, marks each box
 * and goes to the first one. Boxes find their own by their test name, so no screen does it by hand.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import type { CheckLevel } from '@yuhshi/registers/checks';

export interface Need {
  /** True once it is right. */
  ok: boolean;
  /** What is missing and what to do, in one short sentence ("Choose a subject."). */
  words: string;
  /** The box's name as people read it, and what to do without it: under the box only the second, in the list only the first. */
  label?: string;
  short?: string;
  /** The box it is about: its test name. */
  field?: string;
  /** For something outside the form that comes first (the age check): the button that does it. */
  go?: { label: string; onPress: () => void };
  /** `error` when left out; `attention` can be gone past after a yes; `warning` is only said. */
  level?: CheckLevel;
}

const asked = new Map<object, Map<string, string>>();
const heard = new Set<() => void>();
const boxes = new Map<string, number>();
const focusers = new Map<string, () => void>();
const tell = () => heard.forEach((f) => f());

/** Marks the boxes a button waits for; empty clears its own marks. */
export function markNeeds(owner: object, needs: readonly Need[]): void {
  const fields = needs.filter((n) => n.field);
  if (!fields.length && !asked.has(owner)) return;
  if (fields.length) asked.set(owner, new Map(fields.map((n) => [n.field!, n.short ?? n.words])));
  else asked.delete(owner);
  tell();
}
const wordsFor = (field: string | undefined): string | undefined => {
  if (field) for (const m of asked.values()) if (m.has(field)) return m.get(field);
  return undefined;
};
/** What a button said about this box, until it is put right. */
export function useNeeded(field: string | undefined): string | undefined {
  useEffect(() => {
    if (!field) return;
    boxes.set(field, (boxes.get(field) ?? 0) + 1);
    return () => void boxes.set(field, (boxes.get(field) ?? 1) - 1);
  }, [field]);
  return useSyncExternalStore((f) => (heard.add(f), () => void heard.delete(f)), () => wordsFor(field), () => undefined);
}
/** Whether this box is on the screen and says for itself what it needs. */
export const saysItself = (field: string): boolean => (boxes.get(field) ?? 0) > 0;
/** On phones a text box says how it is reached; browsers find every box by name. */
export function useFocuser(field: string | undefined, focus: () => void): void {
  useEffect(() => {
    if (!field || Platform.OS === 'web') return;
    focusers.set(field, focus);
    return () => void (focusers.get(field) === focus && focusers.delete(field));
  });
}
/** Takes the person to a box: into view, and ready to write or choose. */
export function goToField(field: string): void {
  if (Platform.OS !== 'web') return focusers.get(field)?.();
  if (typeof document === 'undefined') return;
  const find = (name: string) => document.querySelector<HTMLElement>(`[data-testid="${name}"]`);
  const el = find(`${field}-menu`) ?? find(field);
  if (!el) return;
  el.scrollIntoView?.({ block: 'center' });
  const box = el.matches('input, textarea, [tabindex], button, [role="button"], [role="checkbox"]') ? el : (el.querySelector<HTMLElement>('input, textarea, [role="radio"], [role="checkbox"], [tabindex="0"]') ?? el);
  box.focus({ preventScroll: true });
}
