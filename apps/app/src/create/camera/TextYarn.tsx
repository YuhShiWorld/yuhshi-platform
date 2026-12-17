/**
 * Writing a text YuhYarn (MVP2 decision 5, owner 2026-12-16: "keep video and add text yarns (words on a colour card), so
 * both are YuhYarns"): the card as it will look, the colours as a row of dots, and the words in the one text field.
 * Opened from the ＋ camera's Text tool in Yarn mode (and its More sheet); posted from the post screen like any YuhYarn.
 */
import { Pressable, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { video } from '@yuhshi/registers/video';
import { parts, space, touchTarget } from '@yuhshi/tokens';
import { Text, TextField, useTheme } from '@yuhshi/ui';
import { useApp } from '../../context';
import { CardFill, TextCard } from '../../components/TextCard';

/** The register's text YuhYarn rules: length, lines, colours. */
export const TEXT_YARN = (video.formats.find((f) => f.id === 'yarns') as unknown as { text: { maxChars: number; maxLines: number; cards: string[]; defaultCard: string } }).text;

export function TextYarnFields({ words, onWords, card, onCard, error }: { words: string; onWords: (w: string) => void; card: string; onCard: (c: string) => void; error?: string | null }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const name = (id: string) => w.t(`textYarn.card.${id}` as WordKey);
  return (
    <View style={{ gap: space.lg }}>
      {/* The card as people will see it (9:16), small enough to leave the field and the dots in view. */}
      <View style={{ alignItems: 'center' }}>
        <View style={{ height: 200, aspectRatio: 9 / 16 }} accessible accessibilityLabel={w.t('textYarn.previewLabel', { colour: name(card) })}>
          <TextCard value={{ words: words.trim(), card }} radius={parts.card.radius} preview testID="text-yarn-preview" />
        </View>
      </View>
      <View style={{ gap: space.sm }}>
        <Text variant="label.control" nativeID="text-yarn-colours">{w.t('textYarn.colour')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup" aria-labelledby="text-yarn-colours" testID="text-yarn-colours">
          {TEXT_YARN.cards.map((id) => {
            const on = id === card;
            return (
              <Pressable
                key={id}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={name(id)}
                onPress={() => onCard(id)}
                style={({ pressed }) => ({ width: touchTarget.min, height: touchTarget.min, borderRadius: touchTarget.min / 2, padding: 3, borderWidth: parts.focus.width, borderColor: on ? colors.brand.text : 'transparent', opacity: pressed ? 0.7 : 1 })}
                testID={`text-yarn-colour-${id}`}
              >
                <View style={{ flex: 1, borderRadius: touchTarget.min / 2, overflow: 'hidden' }}>
                  <CardFill card={id} radius={touchTarget.min / 2} />
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
      <TextField
        label={w.t('textYarn.words')}
        hint={w.t('textYarn.wordsHint')}
        error={error ?? undefined}
        value={words}
        onChangeText={(t) => onWords(t.split('\n').slice(0, TEXT_YARN.maxLines).join('\n'))}
        multiline
        maxLength={TEXT_YARN.maxChars}
        counter
        testID="text-yarn-words"
      />
    </View>
  );
}
