/**
 * Show and hide in the app (rule "show-hide"; owner, 2026-12-25). Passwords, codes, keys and private details start hidden
 * and hide again by themselves (`ShowHide` in `@yuhshi/ui`). The person's own money starts shown, because most people open
 * YuhWallet to see it; its eye hides every amount of theirs at once, and this device remembers the choice. What someone is
 * about to pay, send or receive is always shown where they agree to it.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { EyeButton, HIDDEN_DOTS, hideShown } from '@yuhshi/ui';
import { useApp } from './context';

declare module './settings' {
  interface Prefs {
    /** The person's own money is hidden on this device (YuhWallet, Getting paid, YuhPartners, YuhAds and YuhDev money). */
    moneyHidden?: boolean;
  }
}

export interface OwnMoney {
  hidden: boolean;
  /** The words with the amount, or the dots. */
  say: (words: string) => string;
  /** Read aloud in place of the dots. */
  aloud: { accessibilityLabel?: string };
  /** The eye; `what` says which money, read aloud. */
  eye: (what: string, testID?: string) => React.JSX.Element;
}

export function useOwnMoney(): OwnMoney {
  const { w, prefs, setPrefs } = useApp();
  const hidden = prefs.moneyHidden === true;
  return {
    hidden,
    say: (words) => (hidden ? HIDDEN_DOTS : words),
    aloud: hidden ? { accessibilityLabel: w.t('showHide.hidden') } : {},
    eye: (what, testID = 'money-eye') => <EyeButton shown={!hidden} onPress={() => setPrefs({ moneyHidden: !hidden })} what={what} testID={testID} />,
  };
}

/** Hides what was shown on every new screen, on Quick hide and when YuhShi leaves the screen. */
export function useHideAgain(here: string): void {
  const { hidden } = useApp();
  useEffect(() => hideShown, [here, hidden]);
  useEffect(() => {
    const s = AppState.addEventListener('change', (now) => now === 'background' && hideShown());
    return () => s.remove();
  }, []);
}
