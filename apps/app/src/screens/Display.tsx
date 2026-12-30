import { Switch, View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Check, Choice, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import { openLite, useLiteTry } from '../components/LiteHost';
import type { LiteChoice, ThemeChoice } from '../settings';

export function Display() {
  const { w, prefs, setPrefs, lite } = useApp();
  const { colors } = useTheme();
  const trial = useLiteTry();
  return (
    <Page testID="display">
      <Section title={w.t('display.theme')}>
        <Choice<ThemeChoice> first={['system']}
          label={w.t('display.theme')}
          value={prefs.theme}
          onChange={(theme) => setPrefs({ theme })}
          testID="theme"
          options={[
            { value: 'system', label: w.t('display.themeSystem') },
            { value: 'light', label: w.t('display.themeLight') },
            { value: 'dark', label: w.t('display.themeDark') },
          ]}
        />
      </Section>
      <Section title={w.t('display.easier')}>
        <Padded><Text variant="body.primary" style={{ paddingTop: space.md }}>{w.t('display.contrast')}</Text></Padded>
        <Choice<'auto' | 'on' | 'off'> order={{ fixed: 'pairs' }}
          label={w.t('display.contrast')}
          value={prefs.contrast ?? 'auto'}
          onChange={(contrast) => setPrefs({ contrast })}
          testID="contrast"
          options={[
            { value: 'auto', label: w.t('common.automatic'), hint: w.t('display.contrastAuto') },
            { value: 'on', label: w.t('common.on') },
            { value: 'off', label: w.t('common.off') },
          ]}
        />
        <Check label={w.t('display.roomy')} hint={w.t('display.roomyHint')} checked={prefs.roomy === true} onChange={(roomy) => setPrefs({ roomy })} testID="roomy" />
        <Check label={w.t('display.simple')} hint={w.t('display.simpleHint')} checked={prefs.simple === true} onChange={(simple) => setPrefs({ simple })} testID="simple" />
      </Section>
      <Section title={w.t('display.lite')} hint={w.t('display.liteHint')}>
        <Choice<LiteChoice> order={{ fixed: 'pairs' }}
          label={w.t('display.lite')}
          value={prefs.lite}
          onChange={(v) => (v === 'off' && lite ? trial.back() : setPrefs({ lite: v, liteTry: undefined, liteFor: undefined }))}
          testID="lite"
          options={[
            { value: 'auto', label: w.t('common.automatic') },
            { value: 'on', label: w.t('common.on') },
            { value: 'off', label: w.t('common.off') },
          ]}
        />
        <Padded>
          <Text variant="body.secondary" tone="secondary" testID="lite-state" accessibilityLiveRegion="polite">
            {trial.until !== null ? w.t('lite.trying') : lite ? w.t('display.liteActive') : w.t('display.liteInactive')}
          </Text>
          {trial.until !== null || !lite ? <View style={{ alignItems: 'flex-start', paddingVertical: space.sm }}><Button size="sm" variant="secondary" label={w.t(trial.until !== null ? 'lite.back' : 'lite.day')} onPress={trial.until !== null ? trial.back : openLite} testID="display-lite-try" /></View> : null}
        </Padded>
      </Section>
      <Section>
        <Padded>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={{ flex: 1, gap: space.xxs }}>
              <Text variant="body.primary" nativeID="media-weak-label">{w.t('display.mediaOnWeak')}</Text>
              <Text variant="body.secondary" tone="secondary">{w.t('display.mediaOnWeakHint')}</Text>
            </View>
            <Switch
              value={prefs.mediaOnWeak}
              onValueChange={(mediaOnWeak) => setPrefs({ mediaOnWeak })}
              accessibilityLabel={w.t('display.mediaOnWeak')}
              accessibilityRole="switch"
              trackColor={{ false: colors.border.control, true: colors.brand.fill }}
              thumbColor={colors.background.card}
              testID="media-weak"
            />
          </View>
        </Padded>
      </Section>
    </Page>
  );
}
