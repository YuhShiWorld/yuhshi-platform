/**
 * A person's picture or name that opens their profile. It draws nothing of its own. `inside`: it sits in a card or a row
 * that already has its own tap; there it is a shortcut for a finger or a mouse, and a screen reader or the keyboard
 * reaches the profile from the page that card opens, so no button is ever read inside another button.
 */
import type { ReactNode } from 'react';
import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import { space } from '@yuhshi/tokens';
import { useApp } from '../context';
import { openPerson } from '../person';

type Who = { userId?: string | null; username?: string | null; displayName?: string | null };
export function PersonDoor({ person, name, inside = false, before, style, children, testID }: { person: Who | null | undefined; name?: string; inside?: boolean; /** Closes the sheet or the player it is in first. */ before?: () => void; style?: StyleProp<ViewStyle>; children: ReactNode; testID?: string }) {
  const { w } = useApp();
  // A deleted account, or somebody without a name here, has no profile to open.
  if (!person?.userId || !(person.displayName || person.username || name)) return <>{children}</>;
  const open = () => {
    before?.();
    openPerson(person);
  };
  const shown = name ?? person.displayName ?? `@${person.username}`;
  return (
    <Pressable
      {...(inside ? { accessible: false, focusable: false, tabIndex: -1 as const } : { accessibilityRole: 'link' as const, accessibilityLabel: w.t('person.open', { name: shown }) })}
      onPress={open}
      hitSlop={space.xs}
      style={({ pressed }) => [style, pressed ? { opacity: 0.75 } : null]}
      testID={testID ?? `person-door-${person.userId}`}
    >
      {children}
    </Pressable>
  );
}
