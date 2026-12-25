/**
 * Discreet mode (NOTICE 93; registers/notice.v1.json discreet), chosen for each device in Settings › Safety: what others
 * may see of YuhShi says nothing. It says plainly what a browser still shows. Never why someone would want it.
 */
import { Platform, View } from 'react-native';
import { borderWidth, iconSize, radius, space } from '@yuhshi/tokens';
import { Check, Icon, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded } from './Chrome';

declare module '../settings' {
  interface Prefs {
    /** Discreet mode, on this device only; YuhShi's server knows it for this device's alerts. */
    discreet?: boolean;
  }
}

export function Discreet() {
  const { w, snap, prefs, setPrefs } = useApp();
  const { colors } = useTheme();
  const on = prefs.discreet === true;
  return (
    <View testID="discreet">
      <Check label={w.t('discreet.title')} hint={w.t('discreet.hint')} checked={on} onChange={(x) => setPrefs({ discreet: x })} testID="discreet-on" />
      {on ? (
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            {/* What an alert looks like from now on. */}
            <View accessible accessibilityLabel={w.t('discreet.looks', { words: w.t('notice.plain') })} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: borderWidth.control, borderColor: colors.border.control, backgroundColor: colors.background.main }} testID="discreet-alert">
              <Icon name="home" size={iconSize.md} color={colors.text.secondary} />
              <Text variant="body.primary" style={{ flex: 1, fontWeight: '700' }}>{w.t('notice.plain')}</Text>
            </View>
            {snap.connection === 'offline' ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="discreet-offline">{w.t('discreet.offline')}</Text> : null}
            <Text variant="body.secondary" tone="secondary">{w.t(Platform.OS === 'web' ? 'discreet.browser' : 'discreet.phone')}</Text>
          </View>
        </Padded>
      ) : null}
    </View>
  );
}
