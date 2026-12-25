/** People to choose from, one or several, with a search once there are many (rules 27 and 42). */
import { useState } from 'react';
import { View } from 'react-native';
import { findMatches } from '@yuhshi/registers/find';
import { MENU } from '@yuhshi/registers/menu-order';
import { space } from '@yuhshi/tokens';
import { KeyboardGroup, Row, Text, TextField } from '@yuhshi/ui';
import { useApp } from '../context';
import { nameLine, type Person } from '../gift-circles';
import { breakable, isolate } from '../text-breaks';

export function PeoplePick({ people, chosen, most, onPick, testID }: { people: Person[]; chosen?: readonly string[]; most?: number; onPick: (p: Person) => void; testID: string }) {
  const { w } = useApp();
  const [query, setQuery] = useState('');
  const shown = query.trim() ? findMatches(people, query, { name: (p) => p.displayName ?? p.username ?? '', also: (p) => [p.username ?? ''] }) : people;
  const full = !!chosen && most !== undefined && chosen.length >= most;
  return (
    <KeyboardGroup>
      <View style={{ gap: space.sm }}>
        {people.length >= MENU.searchFrom ? <TextField label={w.t('circle.find')} value={query} onChangeText={setQuery} testID={`${testID}-find`} /> : null}
        <View>
          {shown.map((p) => {
            const on = chosen?.includes(p.userId);
            return <Row key={p.userId} icon="friends" title={nameLine(w, p)} {...(p.displayName && p.username ? { detail: isolate(breakable(`@${p.username}`)) } : {})} {...(chosen ? { checked: !!on } : { action: true })} {...(full && !on ? {} : { onPress: () => onPick(p) })} testID={`${testID}-${p.userId}`} />;
          })}
        </View>
        {shown.length ? null : <Text variant="body.secondary" tone="secondary" testID={`${testID}-none`}>{w.t('circle.notFound')}</Text>}
      </View>
    </KeyboardGroup>
  );
}
