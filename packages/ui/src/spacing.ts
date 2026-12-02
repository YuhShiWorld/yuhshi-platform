import { useWindowDimensions } from 'react-native';
import { parts } from '@yuhshi/tokens';

/** Side spaces for the current width, from the one compact rule in `parts.compact`. */
export function useSpacing() {
  const compact = useWindowDimensions().width < parts.compact.below;
  return {
    compact,
    edge: compact ? parts.compact.edge : parts.page.edge,
    rowInline: compact ? parts.compact.rowInline : parts.row.paddingInline,
    cardPadding: compact ? parts.compact.cardPadding : null,
  };
}
