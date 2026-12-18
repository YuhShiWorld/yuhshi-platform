import { Text as RNText } from 'react-native';
import { fontWeight, parts } from '@yuhshi/tokens';
import { matchedRange } from '@yuhshi/registers/find';
import { fontFamilyFor } from '../fonts';

/**
 * The words of a search result with the letters that matched in bold (menu-order, LOCKED, improvement 2), by the one
 * search rule: the start of a word, case and accents folded. Put inside a `Text`; without a match it is the plain words.
 */
export function MatchText({ text, query }: { text: string; query?: string }) {
  const r = query ? matchedRange(text, query) : null;
  if (!r) return <>{text}</>;
  return (
    <>
      {text.slice(0, r[0])}
      <RNText style={{ fontWeight: parts.mainAction.weight, fontFamily: fontFamilyFor(fontWeight.bold) }} {...({ dataSet: { match: 'on' } } as object)}>
        {text.slice(r[0], r[1])}
      </RNText>
      {text.slice(r[1])}
    </>
  );
}
