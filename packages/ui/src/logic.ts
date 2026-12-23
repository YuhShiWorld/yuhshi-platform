/**
 * Pure styling and behaviour rules for components. Kept separate from rendering
 * so every rule (contrast, labels, sizes) is unit-tested.
 */
import { contrastRatio, deepenForWhite, control, maxFontScale, touchTarget, type ColorTheme } from '@yuhshi/tokens';
import type { IconName } from '@yuhshi/icons';
import type { SyncState } from '@yuhshi/contracts';

// ---------- Buttons ----------

export type ButtonVariant = 'primary' | 'secondary' | 'connection' | 'ghost' | 'destructive';
export type ButtonSize = 'md' | 'sm';

export interface ButtonColors {
  background: string;
  text: string;
  border: string;
}

export function buttonColors(c: ColorTheme, variant: ButtonVariant): ButtonColors {
  switch (variant) {
    case 'primary':
      return { background: c.brand.fill, text: c.brand.onFill, border: c.brand.fill };
    case 'connection':
      return { background: c.connection.fill, text: c.connection.onFill, border: c.connection.fill };
    case 'destructive':
      return { background: c.state.error.solidFill, text: c.state.error.onFill, border: c.state.error.solidFill };
    case 'secondary':
      return { background: 'transparent', text: c.brand.text, border: c.border.control };
    case 'ghost':
      return { background: 'transparent', text: c.brand.text, border: 'transparent' };
  }
}

/** Height per size: md the comfortable 48, sm YouTube's 36 (its touch area reaches 4 further each way, to 44). */
export const buttonHeight: Record<ButtonSize, number> = { md: control.height, sm: control.heightSmall };
/** How far each size's touch area reaches past its edges, so every button is at least the minimum touch target. */
export const buttonReach: Record<ButtonSize, number> = { md: 0, sm: control.touchReachSmall };

/**
 * A main button that is switched on (Keep up became Keeping up, like YouTube's Subscribe becoming Subscribed) turns
 * quiet: the soft grey of the page with plain words, so the change is plain to see (owner, 2026-12-17: "when you click
 * to keep up, it should change").
 */
export function selectedColors(c: ColorTheme): ButtonColors {
  // A soft wash of Spirit with Spirit words and a Spirit edge: plainly the same button, switched on, on the page and
  // on cards in both themes (owner, 2026-12-23: "the color is almost white and not proper").
  return { background: c.selected.fill, text: c.selected.text, border: c.selected.edge };
}

/** Contrast of a button's text against what is actually behind it. */
export function buttonContrast(c: ColorTheme, variant: ButtonVariant | 'selected'): number {
  if (variant === 'selected') return contrastRatio(selectedColors(c).text, selectedColors(c).background);
  const col = buttonColors(c, variant);
  const behind = col.background === 'transparent' ? c.background.main : col.background;
  return contrastRatio(col.text, behind);
}

// ---------- Sync status (honest statuses, postcard language E7) ----------

export type { SyncState };
export type StatusTone = 'neutral' | 'info' | 'success' | 'error' | 'warning';

export interface SyncSpec {
  icon: IconName;
  label: string;
  tone: StatusTone;
  /** Final only after server confirmation (Blueprint §12.12). */
  final: boolean;
}

export const syncSpecs: Record<SyncState, SyncSpec> = {
  'saved-locally': { icon: 'saved-locally', label: 'Saved on this phone', tone: 'neutral', final: false },
  'on-its-way': { icon: 'on-its-way', label: 'Your postcard is on its way', tone: 'info', final: false },
  submitted: { icon: 'pending', label: 'Submitted', tone: 'info', final: false },
  delivered: { icon: 'delivered', label: 'Delivered', tone: 'success', final: true },
  failed: { icon: 'failed', label: "Couldn't send. Tap to try again", tone: 'error', final: true },
  'needs-attention': { icon: 'failed', label: 'Needs your attention', tone: 'warning', final: false },
};

export function toneTextColor(c: ColorTheme, tone: StatusTone): string {
  switch (tone) {
    case 'neutral':
      return c.text.secondary;
    case 'info':
      return c.state.info.text;
    case 'success':
      return c.state.success.text;
    case 'error':
      return c.state.error.text;
    case 'warning':
      return c.state.warning.text;
  }
}

// ---------- Avatar / personal hue (E2) ----------

/** Up to two initials, script-agnostic (works for any letters, not only Latin). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/u).filter(Boolean);
  if (parts.length === 0) return '';
  const first = Array.from(parts[0]!)[0] ?? '';
  const last = parts.length > 1 ? Array.from(parts[parts.length - 1]!)[0] ?? '' : '';
  return (first + last).toLocaleUpperCase();
}

/** Words on a user's personal hue are white (owner, 2026-12-09). */
export function onHue(_hue: string): string {
  return '#FFFFFF';
}

/** A personal hue as a background for white initials: the same hue, only as deep as white needs. */
export function hueFill(hue: string): string {
  return deepenForWhite(hue, 4.5);
}

// ---------- Text scaling ----------

/** Text may grow with the user's setting up to 200% (Font Blueprint §15.7). */
export const maxFontSizeMultiplier = maxFontScale;

/**
 * A username as shown on screen: a long handle may wrap only after a full stop or an underscore, never
 * in the middle of a word (zero-width spaces, display only; never copied into data).
 */
export function wrappableHandle(username: string): string {
  return username.replace(/([._])/g, '$1\u200B');
}

/**
 * "@username" for use inside other text (rows, lists): kept left to right in Arabic so the @ stays in front
 * (a left-to-right isolate), and wrappable only after a full stop or an underscore. Display only.
 */
export function handleText(username: string): string {
  return `⁦@${wrappableHandle(username)}⁩`;
}
