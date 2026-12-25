/**
 * Your YuhYarns archive (owner, 2026-12-08): your own stories after their 24 hours, for you alone. Each can be deleted,
 * and the archive can be switched off (then each story is deleted when its 24 hours end). Nobody else ever sees it.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Row, Skeleton, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import { YarnCollectionPicks, YarnCollections } from '../components/YarnCollections';

type Archived = { id: string; title: string | null; seconds: number; postedAt: string | null };


export function YarnArchive() {
  const { w, session } = useApp();
  const [on, setOn] = useState<boolean | null>(null);
  const [items, setItems] = useState<Archived[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<{ on: boolean; items: Archived[] }>('/v1/me/yarns/archive');
    if (!r.ok) return setFailed(true);
    setFailed(false);
    setOn(r.data.on);
    setItems(r.data.items);
  }, [session]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Page testID="yarn-archive">
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('yarns.archiveIntro')}</Text>
      </Padded>
      {failed ? <Padded><Banner tone="warning" icon="weak-connection" message={w.t('video.needsConnection')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="yarn-archive-failed" /></Padded> : null}
      <Section>
        <Padded>
          <Check
            flush
            label={w.t('yarns.archiveKeep')}
            hint={w.t('yarns.archiveKeepHint')}
            checked={on ?? true}
            onChange={(v) => {
              setOn(v);
              void session.api.put('/v1/me/yarns/archive', { on: v }).then(() => load());
            }}
            testID="yarn-archive-on"
          />
        </Padded>
      </Section>
      <Section>
        <Padded><YarnCollections userId="me" mine testID="yarn-archive-collections" /></Padded>
      </Section>
      <Section title={w.t('yarns.archiveTitle')}>
        {items === null ? (
          failed ? null : <Padded><Skeleton shape="list" /></Padded>
        ) : items.length === 0 ? (
          <Padded><Text variant="body.secondary" tone="secondary" testID="yarn-archive-empty">{on === false ? w.t('yarns.archiveOff') : w.t('yarns.archiveEmpty')}</Text></Padded>
        ) : (
          items.map((y) =>
            asking === y.id ? (
              <Padded key={y.id}>
                <View style={{ gap: space.sm, paddingVertical: space.sm }} testID={`yarn-archive-ask-${y.id}`}>
                  <YarnCollectionPicks videoId={y.id} testID={`yarn-archive-collections-${y.id}`} />
                  <Text variant="body.primary">{w.t('video.deleteSure')}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Button size="sm" variant="destructive" icon="delete" label={w.t('video.delete')} onPress={async () => { await session.queue('video.deleted', y.id, {}, 'essential'); setAsking(null); setItems((l) => (l ?? []).filter((x) => x.id !== y.id)); }} testID={`yarn-archive-delete-${y.id}`} />
                    <Button size="sm" variant="secondary" label={w.t('common.cancel')} onPress={() => setAsking(null)} />
                  </View>
                </View>
              </Padded>
            ) : (
              <Row key={y.id} icon="video" title={y.title ?? w.t('yarns.untitled')} detail={[y.postedAt ? w.date(y.postedAt) : null, w.t('video.length', { seconds: y.seconds })].filter(Boolean).join(' · ')} onPress={() => setAsking(y.id)} testID={`yarn-archive-${y.id}`} />
            ),
          )
        )}
      </Section>
    </Page>
  );
}
