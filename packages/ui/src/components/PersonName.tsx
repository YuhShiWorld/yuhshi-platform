import { wrappableHandle } from '../logic';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Text } from './Text';

export interface PersonNameProps {
  displayName: string | null;
  username: string | null;
  /** Shown when there is no display name yet. */
  fallback: string;
  size?: 'section' | 'card';
}

/** A person as others see them: the name they chose, with @username under it. The real name never appears here (L19). */
export function PersonName({ displayName, username, fallback, size = 'card' }: PersonNameProps) {
  return (
    <View style={{ gap: space.xxs, flexShrink: 1 }}>
      <Text variant={size === 'section' ? 'heading.section' : 'heading.card'}>{displayName ?? fallback}</Text>
      {username ? (
        <Text variant="body.secondary" tone="secondary" accessibilityLabel={`@${username}`} {...({ dir: 'ltr' } as object)}>
          @{wrappableHandle(username)}
        </Text>
      ) : null}
    </View>
  );
}
