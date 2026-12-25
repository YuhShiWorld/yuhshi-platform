import { Platform, Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';
import { parts, typography, type TypographyToken } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { fontFamilyFor } from '../fonts';
import { maxFontSizeMultiplier } from '../logic';

export type TextTone = 'primary' | 'secondary' | 'muted' | 'link';

export interface TextProps extends RNTextProps {
  /** Semantic typography token (Font Blueprint §15.5). */
  variant?: TypographyToken;
  tone?: TextTone;
  /** Override colour with a semantic role colour, e.g. theme.colors.connection.text. */
  color?: string;
  align?: 'auto' | 'left' | 'right' | 'center';
  /**
   * Bold (700) for emphasis (Font Blueprint: "700 Bold: major headings and emphasis"). White words on a card colour
   * are large and bold: 19 px and up in bold, or 24 px (owner, 2026-12-09).
   */
  bold?: boolean;
}

/**
 * YuhShi names with a hyphen (G-YuhGo, G-YuhSet) never break at the hyphen (owner, 2026-12-10, L20): a line could
 * otherwise end in "G-". Only the shown text changes; screen readers read the same name.
 */
export function keepNamesWhole(text: string): string {
  return text.replace(/\bG-(?=Yuh)/g, 'G\u2011');
}

const textFits: TextStyle = Platform.OS === 'web' ? { flexShrink: 1, minWidth: 'auto', minHeight: 'auto' } : { flexShrink: 1 };

const headingVariants: TypographyToken[] = ['display.hero', 'heading.screen', 'heading.section', 'heading.card'];

export function Text({ variant = 'body.primary', tone = 'primary', color, align = 'auto', bold = false, style, children, ...rest }: TextProps) {
  const { colors, rtl, roomy } = useTheme();
  const t = typography[variant];
  // A caller can pin the direction (usernames and addresses always read left to right).
  const pinned = (rest as { dir?: 'ltr' | 'rtl' }).dir;
  const base: TextStyle = {
    fontFamily: fontFamilyFor(bold ? 700 : t.fontWeight),
    fontWeight: String(bold ? 700 : t.fontWeight) as TextStyle['fontWeight'],
    fontSize: t.fontSize,
    lineHeight: Math.round(t.fontSize * t.lineHeight * (roomy ? parts.roomy.line : 1)),
    // Joined scripts (Arabic) are never pulled apart: only their lines and words get more room.
    ...(roomy ? { ...(rtl ? {} : { letterSpacing: t.fontSize * parts.roomy.letter }), ...(Platform.OS === 'web' ? ({ wordSpacing: `${parts.roomy.word}em` } as object) : {}) } : {}),
    color: color ?? colors.text[tone],
    textAlign: align,
    // In a right-to-left language every line starts on the right, even one that opens with a Latin word
    // ("YuhShi …"); otherwise the script decides, so a phrase in Arabic still reads right to left.
    writingDirection: pinned ?? (rtl ? 'rtl' : 'auto'),
    // Text beside an icon or a button in a row wraps inside the room it has instead of running past the edge. React Native
    // on phones never shrinks text by itself, and react-native-web does the same since 0.22; on the web the words also keep
    // their natural least width, so a row never breaks a word in the middle (L20: no cut-off or broken words).
    ...textFits,
    ...('tabularNums' in t && t.tabularNums ? { fontVariant: ['tabular-nums'] as TextStyle['fontVariant'] } : {}),
  };
  return (
    <RNText
      accessibilityRole={headingVariants.includes(variant) ? 'header' : undefined}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      // The web reads the base direction from dir, which react-native-web otherwise sets to "auto".
      {...({ dir: rtl ? 'rtl' : 'auto' } as object)}
      style={[base, style]}
      {...rest}
    >
      {typeof children === 'string' ? keepNamesWhole(children) : Array.isArray(children) ? children.map((c) => (typeof c === 'string' ? keepNamesWhole(c) : c)) : children}
    </RNText>
  );
}
