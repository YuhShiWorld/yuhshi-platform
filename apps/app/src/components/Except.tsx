/**
 * Except… (owner, 2026-12-09): a proper button on its own line under the audience choices, "Except… choose people
 * who can't watch"; once chosen it shows the count ("Except 2 people"). The list is the people you keep up with and
 * your YuhConnect connections; nobody is told they were left out.
 */
import { CouldntLoad } from './CouldntLoad';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, handleText, Row, Skeleton, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';

export type ExceptPerson = { userId: string; displayName: string | null; username: string | null };

export function ExceptButton({ chosen, onChange, testID = 'except' }: { chosen: string[]; onChange: (ids: string[]) => void; testID?: string }) {
  const { w } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ alignSelf: 'stretch' }}>
      <Button
        fullWidth
        variant="secondary"
        icon="hide"
        label={chosen.length ? w.tn('except.count', chosen.length) : w.t('except.button')}
        accessibilityHint={w.t('except.hint')}
        onPress={() => setOpen(true)}
        testID={testID}
      />
      {open ? <ExceptSheet chosen={chosen} onChange={onChange} onClose={() => setOpen(false)} testID={`${testID}-sheet`} /> : null}
    </View>
  );
}

function ExceptSheet({ chosen, onChange, onClose, testID }: { chosen: string[]; onChange: (ids: string[]) => void; onClose: () => void; testID: string }) {
  const { w, session } = useApp();
  const [people, setPeople] = useState<ExceptPerson[] | null>(null);
  const [picked, setPicked] = useState<string[]>(chosen);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    void Promise.all([session.api.get<{ keepingUpWith: ExceptPerson[] }>('/v1/me/keep-up?all=1'), session.api.get<{ friends: ExceptPerson[] }>('/v1/friends?all=1')]).then(([k, f]) => {
      // Someone missing here could be let see a post by mistake, so half a list is not shown as the whole one.
      if (!k.ok || !f.ok) return setFailed(true);
      const all = [...k.data.keepingUpWith, ...f.data.friends];
      setPeople([...new Map(all.map((p) => [p.userId, p])).values()]);
    });
  }, [session]);
  useEffect(load, [load]);
  return (
    <AppSheet
      open
      title={w.t('except.title')}
      onClose={onClose}
      testID={testID}
      footer={
        <Button
          fullWidth
          label={picked.length ? w.tn('except.done', picked.length) : w.t('except.doneNone')}
          onPress={() => {
            onChange(picked);
            onClose();
          }}
          testID={`${testID}-done`}
        />
      }
    >
      <View style={{ gap: space.sm }}>
        <Text variant="body.secondary" tone="secondary">{w.t('except.intro')}</Text>
        {people === null ? failed ? <CouldntLoad onRetry={load} testID={`${testID}-problem`} /> : (
          <Skeleton shape="list" />
        ) : people.length === 0 ? (
          <Text variant="body.secondary" tone="secondary" testID={`${testID}-none`}>{w.t('except.none')}</Text>
        ) : (
          people.map((p) => (
            <Row
              key={p.userId}
              icon="profile"
              title={p.displayName ?? (p.username ? handleText(p.username) : w.t('video.someone'))}
              detail={p.displayName && p.username ? handleText(p.username) : undefined}
              checked={picked.includes(p.userId)}
              onPress={() => setPicked((x) => (x.includes(p.userId) ? x.filter((i) => i !== p.userId) : [...x, p.userId]))}
              testID={`${testID}-${p.userId}`}
            />
          ))
        )}
      </View>
    </AppSheet>
  );
}
