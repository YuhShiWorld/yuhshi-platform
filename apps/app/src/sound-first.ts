import { Platform } from 'react-native';

/**
 * Sound first (owner, 2026-12-10: "It should start with sound and this should be applicable through out the entire
 * YuhShi ecosystem except otherwise"; registers/video.v1.json `sound`): every video a person watches starts with its
 * sound. The phone apps always can. A web browser may refuse sound until the person has tapped, clicked or pressed a
 * key once on that visit; then the video plays muted with "Tap for sound", and the first tap or key anywhere gives
 * every such video its sound back, without a second tap on the video.
 */
let allowed = Platform.OS !== 'web';
const waiting = new Set<() => void>();
// The browser refused a video's sound in this visit (before the first tap), and who is waiting to hear about it.
let refused = false;
const refusals = new Set<() => void>();

type Nav = Navigator & { userActivation?: { hasBeenActive?: boolean }; getAutoplayPolicy?: (type: string) => string };

/** True once the browser is known to allow sound in this visit (always true in the phone apps). */
export function soundAllowed(): boolean {
  if (allowed || typeof navigator === 'undefined') return allowed;
  const nav = navigator as Nav;
  try {
    if (nav.userActivation?.hasBeenActive || nav.getAutoplayPolicy?.('mediaelement') === 'allowed') allowed = true;
  } catch {
    // An older browser without these: the first tap still allows sound.
  }
  return allowed;
}

/** The person tapped, clicked or pressed a key: sound is allowed from now on, and muted videos get it back. */
export function allowSound(): void {
  allowed = true;
  refused = false;
  refusals.clear();
  const fns = [...waiting];
  waiting.clear();
  for (const fn of fns) fn();
}

/** Runs `fn` once sound is allowed (at once if it already is); returns a function that cancels it. */
export function onSoundAllowed(fn: () => void): () => void {
  if (soundAllowed()) {
    fn();
    return () => undefined;
  }
  waiting.add(fn);
  return () => {
    waiting.delete(fn);
  };
}

/**
 * Runs `fn` once when the browser refuses to play a video with sound (at once if it already has in this visit, as the
 * refusal holds for the whole page); never once sound is allowed. Returns a function that cancels it. A video that is
 * still loading is not refused, so a slow connection never mutes it.
 */
export function onSoundRefused(fn: () => void): () => void {
  if (soundAllowed()) return () => undefined;
  if (refused) {
    fn();
    return () => undefined;
  }
  refusals.add(fn);
  return () => {
    refusals.delete(fn);
  };
}

function refuse(): void {
  if (allowed) return;
  refused = true;
  const fns = [...refusals];
  refusals.clear();
  for (const fn of fns) fn();
}

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  // A click (a tap or a mouse) or a key is the person's own act. Muted videos get their sound back just after it, so
  // a click on a video's own sound button is never undone.
  const types = ['click', 'keydown'] as const;
  const first = (e: Event) => {
    if (!e.isTrusted) return;
    for (const type of types) window.removeEventListener(type, first, true);
    setTimeout(allowSound, 0);
  };
  for (const type of types) window.addEventListener(type, first, true);
  // A browser that refuses sound rejects the video's play() with NotAllowedError, which the player itself doesn't catch.
  // That refusal is expected (the video then plays muted with "Tap for sound"), so it isn't reported as an error.
  window.addEventListener('unhandledrejection', (e) => {
    const reason = (e as PromiseRejectionEvent).reason as { name?: string } | undefined;
    if (allowed || reason?.name !== 'NotAllowedError') return;
    e.preventDefault();
    refuse();
  });
}
