/** Discreet mode (registers/notice.v1.json discreet): the switch in Settings › Safety, and what covers YuhShi after it was left. */
import { useEffect } from 'react';
import { AppState, Platform, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { notice } from '@yuhshi/registers/notice';
import { parts, space } from '@yuhshi/tokens';
import { Check, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { setDiscreet } from '../discreet';
import { isBusy } from '../popups';

const web = Platform.OS === 'web';
const DOES = ['1', '2', '3'] as const;
const CANNOT = web ? (['1', '2', '3'] as const) : (['app', '2'] as const);

export function DiscreetChoice() {
  const { w, prefs, setPrefs } = useApp();
  const on = prefs.discreet === true;
  const list = (title: string, keys: readonly string[], part: string) => (
    <View style={{ gap: space.xs }}>
      <Text variant="label.control" accessibilityRole="header">{title}</Text>
      {keys.filter((k) => web || k !== '1' || part !== 'does').map((k) => <Text key={k} variant="body.secondary" tone="secondary">{w.t(`discreet.${part}.${k}` as WordKey)}</Text>)}
    </View>
  );
  return (
    <View testID="discreet">
      <Check label={w.t('discreet.on')} hint={w.t('discreet.hint')} checked={on} onChange={(discreet) => setPrefs({ discreet })} testID="discreet-on" />
      {on ? (
        <View style={{ gap: space.md, padding: parts.card.padding }} testID="discreet-says">
          {list(w.t('discreet.does'), DOES, 'does')}
          {list(w.t('discreet.cannot'), CANNOT, 'cannot')}
        </View>
      ) : null}
    </View>
  );
}

/** Left for a minute, YuhShi comes back covered by Quick hide's plain screen; never during a call, a video or a payment. */
export function DiscreetHost() {
  const { prefs, hidden, setHidden } = useApp();
  const on = prefs.discreet === true;
  useEffect(() => setDiscreet(on), [on]);
  useEffect(() => {
    if (!on || hidden) return;
    let left: ReturnType<typeof setTimeout> | undefined;
    let since: number | null = null;
    const over = () => since !== null && Date.now() - since >= notice.discreet.coverAfterSeconds * 1000;
    const s = AppState.addEventListener('change', (state) => {
      clearTimeout(left);
      if (state === 'active') {
        // A sleeping device runs no timer, so coming back looks at the clock too.
        if (over() && !isBusy()) setHidden(true);
        since = null;
        return;
      }
      since ??= Date.now();
      left = setTimeout(() => !isBusy() && setHidden(true), notice.discreet.coverAfterSeconds * 1000);
    });
    return () => {
      clearTimeout(left);
      s.remove();
    };
  }, [on, hidden, setHidden]);
  return null;
}
