import { useState } from 'react';
import { Image, Platform, Pressable, View } from 'react-native';
import { parts, space } from '@yuhshi/tokens';
import { previewShape, type LinkPreview } from '@yuhshi/registers/link-previews';
import { useTheme } from '../theme';
import { pressStyle, useReducedMotion } from '../motion';
import { Icon } from './Icon';
import { Text } from './Text';

const L = parts.linkPreview;

/**
 * A pasted link's preview (owner, 2026-12-18: "preview size same as that of Facebook"; registers/link-previews.v1.json):
 * Facebook's card. A wide picture (1.91:1) across the top, then the site in small capitals, the title in bold on up to
 * two lines and one line of description; a small or square picture sits at the start of a compact row; with no picture,
 * only the words. As wide as the message, at most `parts.linkPreview.maxWidth`. A tap opens the link; screen readers
 * hear the site and the title. The words are the page's own, so they stop with … (`data-part="link-preview"`).
 */
/** `compact`: always the small row, where a wide picture would crowd what is behind it (YuhPub's live chat over the picture). */
export function LinkCard({ preview, imageUri, onOpen, compact = false, testID }: { preview: LinkPreview; imageUri: string | null; onOpen: () => void; compact?: boolean; testID?: string }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  // Where a compact row has too little room for its words beside the picture (small phones, zoom, very large text), the
  // picture goes and the words keep the whole width, so no word is ever broken.
  const roomy = width === 0 || width >= L.compactImage * L.compactRoomFactor;
  const wanted = !imageUri ? 'words' : compact ? 'compact' : previewShape(preview);
  const shape = wanted === 'compact' && !roomy ? 'words' : wanted;
  const site = (preview.site || preview.host).toUpperCase();
  const words = (
    <View style={{ flex: shape === 'compact' ? 1 : undefined, minWidth: 0, gap: L.gap, padding: L.padding }}>
      <Text variant="meta.footnote" tone="secondary" numberOfLines={1}>{site}</Text>
      {preview.title ? (
        <Text variant="body.primary" style={{ fontWeight: '700' }} numberOfLines={L.titleLines}>
          {preview.title}
        </Text>
      ) : null}
      {preview.description ? (
        <Text variant="meta.footnote" tone="secondary" numberOfLines={L.descriptionLines}>
          {preview.description}
        </Text>
      ) : null}
    </View>
  );
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={[preview.site || preview.host, preview.title].filter(Boolean).join(', ')}
      onPress={onOpen}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      testID={testID}
      {...({ dataSet: { part: 'link-preview' } } as object)}
      {...(Platform.OS === 'web' ? ({ title: preview.url } as object) : {})}
      style={({ pressed }) => ({
        width: '100%',
        maxWidth: L.maxWidth,
        flexDirection: shape === 'compact' ? 'row' : 'column',
        alignItems: shape === 'compact' ? 'center' : 'stretch',
        borderRadius: L.radius,
        borderWidth: L.border,
        borderColor: colors.border.subtle,
        backgroundColor: colors.background.secondary,
        overflow: 'hidden',
        ...pressStyle(pressed, reduced),
      })}
    >
      {shape === 'wide' && imageUri ? (
        <Image source={{ uri: imageUri }} accessibilityIgnoresInvertColors style={{ width: '100%', aspectRatio: L.wideAspect, backgroundColor: colors.background.canvas }} resizeMode="cover" />
      ) : null}
      {shape === 'compact' && imageUri ? (
        <Image source={{ uri: imageUri }} accessibilityIgnoresInvertColors style={{ width: L.compactImage, height: L.compactImage, backgroundColor: colors.background.canvas }} resizeMode="cover" />
      ) : null}
      {shape === 'words' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingStart: L.padding }}>
          <Icon name="link" color={colors.text.secondary} />
          <View style={{ flex: 1, minWidth: 0 }}>{words}</View>
        </View>
      ) : (
        words
      )}
    </Pressable>
  );
}
