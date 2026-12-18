import { Switch, View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Choice, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import type { LiteChoice, ThemeChoice } from '../settings';

export function Display() {
  const { w, prefs, setPrefs, lite } = useApp();
  const { colors } = useTheme();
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
      <Section title={w.t('display.lite')} hint={w.t('display.liteHint')}>
        <Choice<LiteChoice> order={{ fixed: 'pairs' }}
          label={w.t('display.lite')}
          value={prefs.lite}
          onChange={(v) => setPrefs({ lite: v })}
          testID="lite"
          options={[
            { value: 'auto', label: w.t('common.automatic') },
            { value: 'on', label: w.t('common.on') },
            { value: 'off', label: w.t('common.off') },
          ]}
        />
        <Padded>
          <Text variant="body.secondary" tone="secondary" testID="lite-state" accessibilityLiveRegion="polite">
            {lite ? w.t('display.liteActive') : w.t('display.liteInactive')}
          </Text>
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
