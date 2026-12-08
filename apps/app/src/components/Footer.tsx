/**
 * The one footer model in the app (Placeholder and Footer Framework, Part 2): the same columns and legal line as
 * yuhshi.com, built from the registers, showing only pages that are live, with the tagline and the fixed CruxOmni
 * Group copyright in the person's local year. Links open the public site.
 */
import { Linking, Platform as RNPlatform, Pressable, View } from 'react-native';
import { useEffect, useState } from 'react';
import { copyrightLine, msUntilNewYear } from '@yuhshi/contracts';
import { footerModel, ORIGIN } from '@yuhshi/registers';
import { borderWidth, space, touchTarget } from '@yuhshi/tokens';
import { Text, useTheme, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';

function FooterLink({ label, href }: { label: string; href: string }) {
  const { colors } = useTheme();
  const url = `${ORIGIN}${href}`;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      {...(RNPlatform.OS === 'web' ? ({ href: url } as object) : {})}
      onPress={() => {
        if (RNPlatform.OS !== 'web') void Linking.openURL(url);
      }}
      style={{ minHeight: touchTarget.min, justifyContent: 'center' }}
    >
      <Text variant="body.secondary" color={colors.text.secondary} style={{ textDecorationLine: 'underline' }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Footer() {
  const { edge } = useSpacing();
  const { w } = useApp();
  const { colors } = useTheme();
  // The © year changes by itself at local midnight on 1 January, even if the app stays open (L38).
  const [year, setYear] = useState(() => new Date().getFullYear());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = new Date();
      setYear(now.getFullYear());
      timer = setTimeout(tick, msUntilNewYear(now));
    };
    timer = setTimeout(tick, msUntilNewYear(new Date()));
    return () => clearTimeout(timer);
  }, []);
  // The public site's language list decides the footer's words; other languages fall back to English until their pages exist.
  const { columns, legal } = footerModel('en');
  return (
    <View
      accessibilityRole="contentinfo"
      accessibilityLabel={w.t('footer.label')}
      testID="footer"
      style={{ marginTop: space.xxl, paddingTop: space.xl, paddingHorizontal: edge, gap: space.md, borderTopWidth: borderWidth.hairline, borderTopColor: colors.border.subtle }}
    >
      <Text variant="body.secondary" style={{ fontWeight: '600' }}>
        {w.t('app.tagline')}
      </Text>
      {columns.map((c) => (
        <View key={c.id} accessibilityRole="list" accessibilityLabel={c.label} style={{ gap: space.xxs }}>
          <Text variant="label.control">{c.label}</Text>
          {c.links.map((l) => (
            <FooterLink key={l.id} label={l.label} href={l.href} />
          ))}
        </View>
      ))}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg }}>
        {legal.map((l) => (
          <FooterLink key={l.id} label={l.label} href={l.href} />
        ))}
      </View>
      <Text variant="meta.footnote" tone="secondary">
        {copyrightLine(year)}
      </Text>
    </View>
  );
}
