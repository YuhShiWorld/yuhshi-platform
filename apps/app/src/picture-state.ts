/**
 * This person's picture (L26): what they chose, their avatar parts, their photo's status and who sees it.
 * Kept on the phone for offline starts and refreshed from Yuhshi when online. No picker code here, so the
 * Profile tab stays light; the picture screens load on first open.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { avatars, photos } from '@yuhshi/registers';
import type { AvatarSpec } from '@yuhshi/ui';
import { useApp } from './context';

export type Use = (typeof avatars.choices)[number];
export type Who = (typeof photos.visibility.options)[number];
export type PhotoState = null | 'checking' | 'held' | 'shown' | { refused: string };
export interface MyPicture { use: Use; avatar: AvatarSpec | null; photo: PhotoState; who: Who; photoVersion: number }

const KEY = 'picture';
const empty: MyPicture = { use: avatars.defaultChoice as Use, avatar: null, photo: null, who: photos.visibility.default as Who, photoVersion: 0 };

/** This person's picture: kept on the phone for offline starts, refreshed from Yuhshi when online. */
export function useMyPicture() {
  const { session, snap } = useApp();
  const [pic, setPic] = useState<MyPicture>(empty);
  const offline = snap.connection === 'offline';
  const userId = snap.me?.userId;

  useEffect(() => {
    let live = true;
    void session.kept<MyPicture>(KEY).then((p) => live && p && setPic(p));
    return () => {
      live = false;
    };
  }, [session, userId]);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const [p, mine] = await Promise.all([
      session.api.get<{ chosen?: Use; avatar: AvatarSpec | null }>(`/v1/people/${userId}/picture`),
      session.api.get<{ photos: { kind: string; status: string; reason: string | null }[]; settings: { profile: Who } }>('/v1/me/photos'),
    ]);
    if (!p.ok || !mine.ok) return;
    const ph = mine.data.photos.filter((x) => x.kind === 'profile').at(-1);
    const photo: PhotoState = !ph ? null : ph.status === 'refused' ? { refused: ph.reason ?? 'other' } : (ph.status as 'checking' | 'held' | 'shown');
    setPic((old) => {
      const next = { use: p.data.chosen ?? old.use, avatar: p.data.avatar ?? old.avatar, photo, who: mine.data.settings.profile, photoVersion: old.photoVersion };
      void session.keep(KEY, next);
      return next;
    });
  }, [session, userId]);

  useEffect(() => {
    if (!offline) void refresh();
  }, [offline, refresh]);

  const save = useCallback(async (next: MyPicture) => {
    setPic(next);
    await session.keep(KEY, next);
    return session.queue('profile.picture_set', userId!, { use: next.use, ...(next.avatar ? { avatar: next.avatar } : {}) }, 'essential');
  }, [session, userId]);

  return { pic, setPic, save, refresh, offline };
}

/** What to draw for this person on their own screens. */
export function useMyAvatarPicture(pic: MyPicture) {
  const { platform, snap } = useApp();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  return useMemo(() => {
    if (pic.use === 'photo' && pic.photo === 'shown' && snap.me) {
      const uri = `${platform.apiBase}/v1/people/${snap.me.userId}/photos/profile?v=${pic.photoVersion}`;
      return { kind: 'photo' as const, uri, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) };
    }
    if ((pic.use === 'avatar' || pic.use === 'photo') && pic.avatar) return { kind: 'avatar' as const, spec: pic.avatar };
    return { kind: 'initials' as const };
  }, [pic, platform, snap.me, token]);
}

