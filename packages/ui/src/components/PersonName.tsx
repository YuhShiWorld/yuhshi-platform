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
  /** Over video (Premium Fusion): both lines in this colour (cinema.ink), the handle a little softer. */
  color?: string;
  colorSoft?: string;
}

/** A person as others see them: the name they chose, with @username under it. The real name never appears here (L19). */
export function PersonName({ displayName, username, fallback, size = 'card', color, colorSoft }: PersonNameProps) {
  return (
    // Both lines hug the start side (right in Arabic); the handle keeps left-to-right letter order without drifting to the far edge.
    <View style={{ gap: space.xxs, flexShrink: 1, alignItems: 'flex-start' }}>
      <Text variant={size === 'section' ? 'heading.section' : 'heading.card'} {...(color ? { color } : {})}>{displayName ?? fallback}</Text>
      {username ? (
        <Text variant="body.secondary" {...(colorSoft ? { color: colorSoft } : { tone: 'secondary' as const })} style={{ maxWidth: '100%' }} accessibilityLabel={`@${username}`} {...({ dir: 'ltr' } as object)}>
          @{wrappableHandle(username)}
        </Text>
      ) : null}
    </View>
  );
}
