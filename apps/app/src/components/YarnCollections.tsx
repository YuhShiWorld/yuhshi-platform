/**
 * YuhYarn collections (owner, 2026-12-23, decision C; registers/video.v1.json yarns.collections): creators pin chosen
 * YuhYarns to their profile, kept past 24 hours. Everything else goes to the private archive as before. Others see
 * only collections with YuhYarns they may see; never across a block. They open in the YuhYarn player.
 */
import { CouldntLoad } from './CouldntLoad';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Check, IconButton, Row, Text, TextField } from '@yuhshi/ui';
import { video } from '@yuhshi/registers/video';
import { useApp } from '../context';
import { openYarns } from '../yarns';
import { needWords } from '../needs';

export type YarnCollection = { id: string; name: string; cover: { id: string } | null; items?: string[] };
const RULES = (video as unknown as { yarns: { collections: { max: number; nameMaxChars: number; itemsMax: number } } }).yarns.collections;

export function useYarnCollections(userId: string | 'me') {
  const { session } = useApp();
  const [list, setList] = useState<YarnCollection[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<{ collections: YarnCollection[] }>(`/v1/users/${userId}/yarn-collections`);
    if (r.ok) setList(r.data.collections);
    setFailed(!r.ok);
  }, [session, userId]);
  useEffect(() => void load(), [load]);
  return { list, load, setList, failed: failed && list === null };
}

/** A person's collections as rows that open in the YuhYarn player; your own can be made and removed here. */
export function YarnCollections({ userId, mine, onPlay, testID = 'yarn-collections' }: { userId: string | 'me'; mine: boolean; onPlay?: () => void; testID?: string }) {
  const { w, session } = useApp();
  const { list, load, failed } = useYarnCollections(userId);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  if (failed && mine) return <CouldntLoad onRetry={() => void load()} testID={`${testID}-problem`} />;
  if (!list || (!mine && !list.length)) return null;
  const make = async () => {
    const r = await session.api.post<{ collection: YarnCollection }>('/v1/me/yarn-collections', { name: name.trim() });
    if (!r.ok) return setProblem(r.message ?? w.t('yarn.cantNow'));
    setName('');
    setProblem(null);
    void load();
  };
  return (
    <View style={{ gap: space.xs }} testID={testID}>
      <Text variant="heading.card" accessibilityRole="header">{w.t('yarn.collections')}</Text>
      {mine ? <Text variant="meta.footnote" tone="secondary">{w.t('yarn.collectionsHint')}</Text> : null}
      {list.map((c) =>
        removing === c.id ? (
          <View key={c.id} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingVertical: space.xs }}>
            <Button size="sm" variant="destructive" icon="delete" label={w.t('yarn.collectionRemove')} onPress={async () => { await session.api.post(`/v1/me/yarn-collections/${c.id}/remove`); setRemoving(null); void load(); }} testID={`${testID}-remove-${c.id}`} />
            <Button size="sm" variant="secondary" label={w.t('common.cancel')} onPress={() => setRemoving(null)} />
          </View>
        ) : (
          <Row
            key={c.id}
            icon="saved-locally"
            title={c.name}
            onPress={() => {
              if (!c.cover) return mine ? setRemoving(c.id) : undefined;
              openYarns({ collection: c.id });
              onPlay?.();
            }}
            trailing={mine ? <IconButton icon="delete" accessibilityLabel={w.t('yarn.collectionRemove')} onPress={() => setRemoving(c.id)} testID={`${testID}-ask-${c.id}`} /> : undefined}
            testID={`${testID}-${c.id}`}
          />
        ),
      )}
      {mine && list.length < RULES.max ? (
        <View style={{ gap: space.sm }}>
          <TextField label={w.t('yarn.collectionName')} value={name} onChangeText={setName} maxLength={RULES.nameMaxChars} error={problem ?? undefined} testID={`${testID}-name`} />
          <View style={{ alignSelf: 'flex-start' }}>
            <Button size="sm" label={w.t('yarn.collectionNew')} needs={[needWords(w, name, { label: w.t('yarn.collectionName'), field: `${testID}-name` })]} onPress={() => void make()} testID={`${testID}-new`} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** For one of your own YuhYarns: tick the collections it is pinned to. */
export function YarnCollectionPicks({ videoId, testID = 'yarn-collection-picks' }: { videoId: string; testID?: string }) {
  const { w, session } = useApp();
  const { list, setList } = useYarnCollections('me');
  if (!list?.length) return null;
  return (
    <View testID={testID}>
      <Text variant="meta.footnote" tone="secondary">{w.t('yarn.collectionAdd')}</Text>
      {list.map((c) => {
        const on = (c.items ?? []).includes(videoId);
        return (
          <Check
            key={c.id}
            flush
            label={c.name}
            checked={on}
            onChange={async (v) => {
              const r = await session.api.post(`/v1/me/yarn-collections/${c.id}/items`, { video: videoId, on: v });
              if (r.ok) setList((l) => (l ?? []).map((x) => (x.id === c.id ? { ...x, items: v ? [...(x.items ?? []), videoId] : (x.items ?? []).filter((i) => i !== videoId), cover: x.cover ?? { id: videoId } } : x)));
            }}
            testID={`${testID}-${c.id}`}
          />
        );
      })}
    </View>
  );
}
