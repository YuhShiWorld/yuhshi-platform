/**
 * Save to a list (owner, 2026-12-17: "option to save to lists for later like Favourite, etc option to create your
 * List, also make it public or private ... Apply this Everywhere applicable through out the entire YuhShi ecosystem").
 * YuhSave opens Save to: Save to phone first, then Watch later, Favourites and the person's own lists, each one tap to
 * tick or untick, and New list (a name and Public or Private). Changes go through the outbox, so they work offline; a
 * public list needs the age check. Saving never tells the creator. Public lists show on the person's profile and in
 * their person card; others see only the videos in them they may see (the server decides).
 */
import { part } from '../part';
import { CouldntLoad, useLoaded } from './CouldntLoad';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { video } from '@yuhshi/registers/video';
import { space } from '@yuhshi/tokens';
import { Button, IconButton, Row, Segmented, Skeleton, Text, TextField, useTheme, type IconName } from '@yuhshi/ui';
import { CopyLink } from './CopySecret';
import { useApp } from '../context';
import { requestWatch } from '../viewer-bus';
import { nudgeLaterOffline } from '../later-offline';
import { AppSheet } from './AppSheet';
import { Section } from './Chrome';
import { breakable, isolate } from '../text-breaks';
import type { Navigate } from '../screens/Shell';
import { need, needChange, needWords } from '../needs';

// YuhMarket's sheet loads only when someone opens an item, so the video screens stay as light as before.
const MarketItemSheet = part('MarketItemSheet.MarketItemSheet', () => import('./MarketItemSheet').then((m) => m.MarketItemSheet));
const L = video.lists;
export type ListKind = 'later' | 'favourites' | 'own';
export type ListView = {
  id: string;
  kind: ListKind;
  name: string | null;
  visibility: 'private' | 'public';
  count: number;
  cover: string | null;
  sort?: 'newest' | 'oldest';
  /** YuhMarket items kept beside the videos. */
  things?: number;
};
type Thing = { id: string; title: string; category: string; seller: { username: string | null; displayName: string | null } };
type ListVideo = { id: string; title: string | null; seconds: number; format: string; creator: { displayName?: string | null; username?: string | null } | null };
type Load = { lists: ListView[]; holding: string[]; offline: boolean };

const BUILT_IN: ListView[] = [
  {
    id: 'later',
    kind: 'later',
    name: null,
    visibility: 'private',
    count: 0,
    cover: null,
  },
  {
    id: 'favourites',
    kind: 'favourites',
    name: null,
    visibility: 'private',
    count: 0,
    cover: null,
  },
];

export const listIcon = (l: Pick<ListView, 'kind'>): IconName => (l.kind === 'later' ? 'timer' : 'rail-save');
export function listName(w: { t: (k: WordKey) => string }, l: Pick<ListView, 'kind' | 'name'>): string {
  return l.kind === 'later' ? w.t('lists.later') : l.kind === 'favourites' ? w.t('lists.favourites') : (l.name ?? '');
}
const canBePublic = (l: Pick<ListView, 'kind'>) => l.kind !== 'later';

/** The person's lists and, for one video, which of them hold it. Built-ins show even offline. */
export function useMyLists(videoId: string | null, open = true) {
  const { session } = useApp();
  const [state, setState] = useState<Load>({
    lists: BUILT_IN,
    holding: [],
    offline: false,
  });
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<{ lists: ListView[]; holding: string[] }>(`/v1/me/lists${videoId ? `?video=${videoId}` : ''}`);
    if (r.ok)
      setState({
        lists: r.data.lists,
        holding: r.data.holding,
        offline: false,
      });
    else setState((s) => ({ ...s, offline: true }));
    setLoaded(true);
  }, [session, videoId]);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  return { ...state, loaded, reload: load, set: setState };
}

/** Sends one list change through the outbox; true when it was kept on this phone to send. */
function useListChange() {
  const { session, snap } = useApp();
  const me = snap.me?.userId ?? '';
  return async (type: 'list.created' | 'list.changed' | 'list.deleted' | 'list.saved' | 'list.unsaved', payload: Record<string, unknown>) => {
    const kept = await session.queue(type, me, payload, 'essential');
    // Watch later works offline: a change to it brings the offline copies in line.
    if (payload.list === 'later') nudgeLaterOffline();
    return kept;
  };
}

/** The New list form: a name and Public or Private. */
function NewList({ onMade, onCancel, testID }: { onMade: (l: ListView) => void; onCancel: () => void; testID: string }) {
  const { w } = useApp();
  const change = useListChange();
  const [name, setName] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const clean = name.replace(/\s+/g, ' ').trim();
  const tooLong = [...clean].length > L.nameMaxChars;
  const make = async () => {
    if (!clean || tooLong) return;
    const id = newId('savedList');
    await change('list.created', { list: id, name: clean, visibility });
    onMade({ id, kind: 'own', name: clean, visibility, count: 0, cover: null });
  };
  return (
    <View style={{ gap: space.md }} testID={testID}>
      {/* Who sees it first, so Make sits right under the name and comes up above the keyboard with it (rule 23). */}
      <Segmented
        label={w.t('lists.whoSees')}
        value={visibility}
        onChange={setVisibility}
        options={[
          {
            value: 'private',
            label: w.t('lists.private'),
            icon: 'lock',
            hint: w.t('lists.privateHint'),
          },
          {
            value: 'public',
            label: w.t('lists.public'),
            icon: 'world',
            hint: w.t('lists.publicHint'),
          },
        ]}
        testID={`${testID}-who`}
      />
      <TextField
        label={w.t('lists.name')}
        value={name}
        onChangeText={setName}
        counter
        maxLength={L.nameMaxChars}
        error={tooLong ? w.t('lists.nameTooLong', { n: L.nameMaxChars }) : undefined}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={() => void make()}
        testID={`${testID}-name`}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button label={w.t('lists.make')} needs={[needWords(w, clean, { label: w.t('lists.name'), field: `${testID}-name` }), need(!tooLong, w.t('lists.nameTooLong', { n: L.nameMaxChars }), `${testID}-name`)]} onPress={() => void make()} testID={`${testID}-make`} />
        <Button variant="ghost" label={w.t('common.cancel')} onPress={onCancel} testID={`${testID}-cancel`} />
      </View>
    </View>
  );
}

/**
 * Save to (YuhSave on every player): Save to phone, then the person's lists with a tick each, then New list.
 * `onPhone` is null where the video can't be saved to the phone (the creator switched it off); a short note says so.
 */
export function SaveToSheet({
  videoId,
  open,
  onClose,
  onPhone,
  phoneOff,
  onHolding,
  testID = 'save-to',
}: {
  videoId: string;
  open: boolean;
  onClose: () => void;
  onPhone: () => void;
  phoneOff: boolean;
  onHolding?: (inAny: boolean) => void;
  testID?: string;
}) {
  const { w } = useApp();
  const { colors } = useTheme();
  const mine = useMyLists(videoId, open);
  const change = useListChange();
  const [making, setMaking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!open) {
      setMaking(false);
      setNote(null);
    }
  }, [open]);
  useEffect(() => onHolding?.(mine.holding.length > 0), [mine.holding, onHolding]);
  const toggle = async (l: ListView) => {
    const on = !mine.holding.includes(l.id);
    mine.set((s) => ({
      ...s,
      holding: on ? [...s.holding, l.id] : s.holding.filter((x) => x !== l.id),
      lists: s.lists.map((x) => (x.id === l.id ? { ...x, count: Math.max(0, x.count + (on ? 1 : -1)) } : x)),
    }));
    await change(on ? 'list.saved' : 'list.unsaved', {
      list: l.id,
      video: videoId,
    });
    setNote(w.t(on ? 'lists.savedTo' : 'lists.removedFrom', { name: listName(w, l) }));
  };
  return (
    <AppSheet closesWithKeyboard open={open} title={w.t('lists.saveTitle')} onClose={onClose} testID={testID}>
      <View style={{ gap: space.xs }}>
        <Row
          icon="download"
          title={w.t('lists.toPhone')}
          detail={phoneOff ? w.t('lists.toPhoneOff') : w.t('lists.toPhoneHint')}
          onPress={
            phoneOff
              ? undefined
              : () => {
                  onClose();
                  onPhone();
                }
          }
          testID={`${testID}-phone`}
        />
        {mine.lists.map((l) => {
          const on = mine.holding.includes(l.id);
          return (
            <Row
              key={l.id}
              icon={listIcon(l)}
              title={listName(w, l)}
              detail={w.t(l.visibility === 'public' ? 'lists.public' : 'lists.private')}
              checked={on}
              onPress={() => void toggle(l)}
              testID={`${testID}-list-${l.kind === 'own' ? 'own' : l.kind}${l.kind === 'own' ? `-${mine.lists.filter((x) => x.kind === 'own').indexOf(l)}` : ''}`}
            />
          );
        })}
        {making ? (
          <NewList
            onCancel={() => setMaking(false)}
            onMade={(l) => {
              setMaking(false);
              mine.set((s) => ({
                ...s,
                lists: [...s.lists, { ...l, count: 1 }],
                holding: [...s.holding, l.id],
              }));
              void change('list.saved', { list: l.id, video: videoId });
              setNote(w.t('lists.savedTo', { name: listName(w, l) }));
            }}
            testID={`${testID}-new`}
          />
        ) : (
          <Row icon="add" title={w.t('lists.new')} onPress={() => setMaking(true)} testID={`${testID}-new-open`} />
        )}
        <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" style={{ color: note ? colors.text.primary : colors.text.secondary }} testID={`${testID}-note`}>
          {note ?? (mine.offline && mine.loaded ? w.t('lists.offline') : w.t('lists.note'))}
        </Text>
      </View>
    </AppSheet>
  );
}

/** The YuhMarket items in a list; a tap opens the item, and its owner can take it out. */
function ListThings({ list, things, onOpen, onRemove }: { list: ListView; things: Thing[]; onOpen: (id: string) => void; onRemove?: (id: string) => void }) {
  const { w } = useApp();
  return (
    <View testID="list-things">
      <Text variant="label.control" accessibilityRole="header">{w.t('lists.thingsTitle')}</Text>
      {things.map((t, k) => (
        <Row
          key={t.id}
          icon="market"
          title={isolate(t.title)}
          detail={`${w.t(`market.cat.${t.category}` as WordKey)} · ${isolate(t.seller.username ? `@${breakable(t.seller.username)}` : (t.seller.displayName ?? w.t('video.someone')))}`}
          onPress={() => onOpen(t.id)}
          trailing={onRemove ? <IconButton icon="delete" accessibilityLabel={w.t('lists.removeThing', { title: isolate(t.title), name: listName(w, list) })} onPress={() => onRemove(t.id)} testID={`list-thing-remove-${k}`} /> : undefined}
          testID={`list-thing-${k}`}
        />
      ))}
    </View>
  );
}

/** Someone else's public list that holds only YuhMarket items: there is nothing to play, so it opens as a list. */
function ThingsSheet({ list, userId, onOpen, onClose }: { list: ListView; userId: string; onOpen: (id: string) => void; onClose: () => void }) {
  const { w, session } = useApp();
  const { data: things, failed, again } = useLoaded(useCallback(() => session.api.get<{ things: Thing[] }>(`/v1/people/${userId}/lists/${list.id}`), [session, userId, list.id]), (d) => d.things);
  return (
    <AppSheet open title={listName(w, list)} onClose={onClose} testID="list-things-sheet">
      {failed ? <CouldntLoad onRetry={again} /> : things?.length ? <ListThings list={list} things={things} onOpen={onOpen} /> : things ? <Text variant="body.secondary" tone="secondary">{w.t('lists.empty')}</Text> : <Skeleton shape="list" rows={2} />}
    </AppSheet>
  );
}

/** One list's settings for its owner: name, Public or Private, Delete. Watch later has none but its name. */
function ListSettings({ list, userId, place, onMove, onClose, onChanged, onThing }: { onThing: (id: string) => void; list: ListView; userId: string; place: { at: number; of: number } | null; onMove: (by: -1 | 1) => void; onClose: () => void; onChanged: (l: ListView | null) => void }) {
  const { w, session } = useApp();
  // The videos in it (remove one), newest or oldest saved first, the ones you can no longer watch, and its link.
  const [inside, setInside] = useState<{ items: ListVideo[]; things: Thing[]; unavailable: string[]; link: string | null; sort: 'newest' | 'oldest' } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<{ items: ListVideo[]; things?: Thing[]; unavailable: string[]; list: { link: string | null; sort: 'newest' | 'oldest' } }>(`/v1/people/${userId}/lists/${list.id}`);
    if (r.ok) setInside({ items: r.data.items, things: r.data.things ?? [], unavailable: r.data.unavailable ?? [], link: r.data.list.link, sort: r.data.list.sort });
  }, [session, userId, list.id]);
  useEffect(() => {
    void load();
  }, [load, list.visibility]);
  const change = useListChange();
  const [name, setName] = useState(list.name ?? '');
  const [confirm, setConfirm] = useState(false);
  const clean = name.replace(/\s+/g, ' ').trim();
  const tooLong = [...clean].length > L.nameMaxChars;
  return (
    <AppSheet open title={listName(w, list)} onClose={onClose} testID="list-settings">
      <View style={{ gap: space.md }}>
        {list.kind === 'own' ? (
          <>
            <TextField
              label={w.t('lists.name')}
              value={name}
              onChangeText={setName}
              counter
              maxLength={L.nameMaxChars}
              error={tooLong ? w.t('lists.nameTooLong', { n: L.nameMaxChars }) : undefined}
              testID="list-settings-name"
            />
            <Button
              size="sm"
              variant="secondary"
              label={w.t('lists.rename')}
              needs={[needWords(w, clean, { label: w.t('lists.name'), field: 'list-settings-name' }), need(!tooLong, w.t('lists.nameTooLong', { n: L.nameMaxChars }), 'list-settings-name'), !!clean && needChange(w, clean !== list.name)]}
              onPress={() => {
                void change('list.changed', { list: list.id, name: clean });
                onChanged({ ...list, name: clean });
              }}
              testID="list-settings-rename"
            />
          </>
        ) : null}
        {canBePublic(list) ? (
          <Segmented
            label={w.t('lists.whoSees')}
            value={list.visibility}
            onChange={(visibility) => {
              void change('list.changed', { list: list.id, visibility });
              onChanged({ ...list, visibility });
            }}
            options={[
              {
                value: 'private',
                label: w.t('lists.private'),
                icon: 'lock',
                hint: w.t('lists.privateHint'),
              },
              {
                value: 'public',
                label: w.t('lists.public'),
                icon: 'world',
                hint: w.t('lists.publicHint'),
              },
            ]}
            testID="list-settings-who"
          />
        ) : (
          <Text variant="body.secondary" tone="secondary">
            {w.t('lists.laterPrivate')}
          </Text>
        )}
        {place && place.of > 1 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID="list-settings-order">
            <Button size="sm" variant="secondary" icon="collapse" label={w.t('lists.moveUp')} disabled={place.at === 0} onPress={() => onMove(-1)} testID="list-settings-up" />
            <Button size="sm" variant="secondary" icon="expand" label={w.t('lists.moveDown')} disabled={place.at >= place.of - 1} onPress={() => onMove(1)} testID="list-settings-down" />
          </View>
        ) : null}
        {list.visibility === 'public' && inside?.link ? (
          <View style={{ gap: space.xs }}>
            <CopyLink link={inside.link} linkID="list-settings-link" testID="list-settings-copy" />
            {/* On the web the copy icon does it; phones have their own share sheet. */}
            {Platform.OS === 'web' ? null : (
            <Button
              size="sm"
              variant="secondary"
              icon="share"
              label={copied ?? w.t('lists.shareLink')}
              onPress={async () => {
                try {
                  await Share.share({ message: inside.link! });
                } catch {
                  setCopied(w.t('links.cantCopy'));
                }
              }}
              testID="list-settings-share"
            />
            )}
          </View>
        ) : null}
        {inside && inside.items.length > 1 ? (
          <Segmented
            label={w.t('lists.order')}
            value={inside.sort}
            onChange={(sort) => {
              setInside((x) => (x ? { ...x, sort, items: [...x.items].reverse() } : x));
              void change('list.changed', { list: list.id, sort });
            }}
            options={[
              { value: 'newest', label: w.t('lists.newestFirst') },
              { value: 'oldest', label: w.t('lists.oldestFirst') },
            ]}
            testID="list-settings-sort"
          />
        ) : null}
        {inside?.unavailable.length ? (
          <View style={{ gap: space.xs }} testID="list-settings-gone">
            <Text variant="body.secondary" tone="secondary">{w.tn('lists.unavailable', inside.unavailable.length, { n: String(inside.unavailable.length) })}</Text>
            <Button
              size="sm"
              variant="secondary"
              icon="delete"
              label={w.t('lists.removeUnavailable')}
              onPress={() => {
                for (const id of inside.unavailable) void change('list.unsaved', { list: list.id, video: id });
                setInside((x) => (x ? { ...x, unavailable: [] } : x));
              }}
              testID="list-settings-gone-remove"
            />
          </View>
        ) : null}
        {inside?.items.length ? (
          <View testID="list-settings-videos">
            {inside.items.map((v, k) => (
              <Row
                key={v.id}
                icon="video"
                title={v.title ?? w.t('video.untitled', { name: v.creator?.displayName ?? w.t('video.someone') })}
                detail={`${v.creator?.displayName ?? (v.creator?.username ? `@${v.creator.username}` : '')} · ${w.t('video.length', { seconds: v.seconds })}`}
                trailing={
                  <IconButton
                    icon="delete"
                    accessibilityLabel={w.t('lists.removeVideo', { name: listName(w, list) })}
                    onPress={() => {
                      void change('list.unsaved', { list: list.id, video: v.id });
                      setInside((x) => (x ? { ...x, items: x.items.filter((y) => y.id !== v.id) } : x));
                      onChanged({ ...list, count: Math.max(0, list.count - 1) });
                    }}
                    testID={`list-settings-remove-${k}`}
                  />
                }
                testID={`list-settings-video-${k}`}
              />
            ))}
          </View>
        ) : inside && !inside.things.length ? (
          <Text variant="body.secondary" tone="secondary" testID="list-settings-empty">{w.t('lists.empty')}</Text>
        ) : null}
        {inside?.things.length ? (
          <ListThings
            list={list}
            things={inside.things}
            onOpen={onThing}
            onRemove={(id) => {
              void session.api.post(`/v1/market/items/${id}/save`, { list: list.id, on: false }).then((r) => {
                if (!r.ok) return;
                setInside((x) => (x ? { ...x, things: x.things.filter((y) => y.id !== id) } : x));
                onChanged({ ...list, things: Math.max(0, (list.things ?? 0) - 1) });
              });
            }}
          />
        ) : null}
        {list.kind === 'own' ? (
          confirm ? (
            <View style={{ gap: space.sm }}>
              <Text variant="body.secondary">{w.t('lists.deleteSure', { name: listName(w, list) })}</Text>
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  gap: space.sm,
                }}
              >
                <Button
                  variant="destructive"
                  label={w.t('lists.delete')}
                  onPress={() => {
                    void change('list.deleted', { list: list.id });
                    onChanged(null);
                  }}
                  testID="list-settings-delete-yes"
                />
                <Button variant="ghost" label={w.t('common.cancel')} onPress={() => setConfirm(false)} testID="list-settings-delete-no" />
              </View>
            </View>
          ) : (
            <Button size="sm" variant="ghost" icon="delete" label={w.t('lists.delete')} onPress={() => setConfirm(true)} testID="list-settings-delete" />
          )
        ) : null}
      </View>
    </AppSheet>
  );
}

/**
 * A person's lists as rows: yours (all, with settings and New list) or someone else's public ones. A tap plays the
 * list in the viewer.
 */
export function ListsSection({ userId, mine, onPlay, nav, testID = 'lists' }: { userId: string; mine: boolean; onPlay?: () => void; nav?: Navigate; testID?: string }) {
  const { w, session } = useApp();
  const [lists, setLists] = useState<ListView[] | null>(mine ? BUILT_IN : null);
  const [offline, setOffline] = useState(false);
  const [settings, setSettings] = useState<ListView | null>(null);
  const [making, setMaking] = useState(false);
  // An item opens over the lists; Back returns to where the person was.
  const [thing, setThing] = useState<string | null>(null);
  const [onlyThings, setOnlyThings] = useState<ListView | null>(null);
  const change = useListChange();
  useEffect(() => {
    let live = true;
    void session.api.get<{ lists: ListView[] }>(`/v1/people/${userId}/lists`).then((r) => {
      if (!live) return;
      if (r.ok) setLists(r.data.lists);
      else setOffline(true);
    });
    return () => {
      live = false;
    };
  }, [session, userId]);
  if (!mine && (!lists || lists.length === 0)) return null;
  const count = (n: number) => (n > 99 ? '99+' : String(n));
  return (
    <View testID={testID}>
      <Section title={mine ? w.t('lists.yours') : w.t('lists.theirs')}>
        {(lists ?? []).map((l, k) => (
          <Row
            key={l.id}
            icon={listIcon(l)}
            title={listName(w, l)}
            detail={`${l.count || (!l.things && !offline) ? `${w.tn('lists.videos', l.count, { n: count(l.count) })} · ` : ''}${l.things ? `${w.tn('lists.things', l.things)} · ` : ''}${w.t(l.visibility === 'public' ? 'lists.public' : 'lists.private')}`}
            onPress={
              l.count > 0
                ? () => {
                    requestWatch({ kind: 'list', userId, list: l.id });
                    onPlay?.();
                  }
                : l.things
                  ? () => (mine ? setSettings(l) : setOnlyThings(l))
                  : undefined
            }
            trailing={
              mine ? (
                <IconButton
                  icon="more"
                  accessibilityLabel={w.t('lists.settings', {
                    name: listName(w, l),
                  })}
                  onPress={() => setSettings(l)}
                  testID={`${testID}-settings-${k}`}
                />
              ) : undefined
            }
            testID={`${testID}-row-${k}`}
          />
        ))}
        {mine ? (
          making ? (
            <NewList
              onCancel={() => setMaking(false)}
              onMade={(l) => {
                setMaking(false);
                setLists((s) => [...(s ?? []), l]);
              }}
              testID={`${testID}-new`}
            />
          ) : (
            <Row icon="add" title={w.t('lists.new')} onPress={() => setMaking(true)} testID={`${testID}-new-open`} />
          )
        ) : null}
        {offline && mine ? (
          <Text variant="meta.footnote" tone="secondary" testID={`${testID}-offline`}>
            {w.t('lists.offline')}
          </Text>
        ) : null}
        {settings ? (
          <ListSettings
            list={settings}
            userId={userId}
            place={settings.kind === 'own' ? { at: (lists ?? []).filter((x) => x.kind === 'own').findIndex((x) => x.id === settings.id), of: (lists ?? []).filter((x) => x.kind === 'own').length } : null}
            onMove={(by) => {
              const own = (lists ?? []).filter((x) => x.kind === 'own');
              const at = own.findIndex((x) => x.id === settings.id);
              const to = Math.max(0, Math.min(own.length - 1, at + by));
              if (to === at) return;
              own.splice(at, 1);
              own.splice(to, 0, settings);
              setLists((s2) => [...(s2 ?? []).filter((x) => x.kind !== 'own'), ...own]);
              void change('list.changed', { list: settings.id, position: to });
            }}
            onClose={() => setSettings(null)}
            onThing={(id) => {
              setSettings(null);
              setThing(id);
            }}
            onChanged={(l) => {
              setLists((s) => (s ?? []).flatMap((x) => (x.id !== settings.id ? [x] : l ? [l] : [])));
              setSettings(l);
              if (!l) setSettings(null);
            }}
          />
        ) : null}
        {onlyThings ? <ThingsSheet list={onlyThings} userId={userId} onClose={() => setOnlyThings(null)} onOpen={(id) => { setOnlyThings(null); setThing(id); }} /> : null}
        {thing ? <Suspense fallback={null}><MarketItemSheet id={thing} nav={nav} onClose={() => setThing(null)} /></Suspense> : null}
      </Section>
    </View>
  );
}
