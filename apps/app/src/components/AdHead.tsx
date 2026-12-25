/** The first line of an ad (registers/ads.v1.json): the "Ad" mark with whose ad it is beside it, and the line under its words that says where it leads. */
import { createContext, useContext, type ReactNode } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Text } from '@yuhshi/ui';
import { breakable, isolate } from '../text-breaks';

const Named = createContext(false);
/** The mark and the business on one line. What is inside doesn't say the business a second time. */
export function AdHead({ mark, by, children }: { mark: ReactNode; /** Null: what is inside says it. */ by: string | null; children: ReactNode }) {
  return (
    <Named.Provider value={by !== null}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} testID="ad-head">
        {mark}
        {by ? <Text variant="body.secondary" tone="secondary" style={{ flex: 1, minWidth: 0 }} testID="ad-by">{isolate(by)}</Text> : null}
      </View>
      {children}
    </Named.Provider>
  );
}
/** Whose ad it is, unless its first line said it, and the site it leads to. An address goes to a line of its own before it breaks, so its halves never stand on different sides. */
export function AdBy({ by, host }: { by: string; host?: string | null | undefined }) {
  const named = useContext(Named);
  if (named && !host) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs }}>
      {named ? null : <Text variant="meta.footnote" tone="secondary">{`${isolate(by)}${host ? ' ·' : ''}`}</Text>}
      {host ? <Text variant="meta.footnote" tone="secondary" {...({ dir: 'ltr' } as object)} testID="ad-host">{breakable(host)}</Text> : null}
    </View>
  );
}
