/**
 * This person's picture (L26): what they chose, their avatar parts, their photo's status and who sees it.
 * Kept on the phone for offline starts and refreshed from YuhShi when online. No picker code here, so the
 * Profile tab stays light; the picture screens load on first open.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { avatars, photos } from '@yuhshi/registers';
import type { AvatarSpec, CoverSpec } from '@yuhshi/ui';
import { useApp } from './context';

export type Use = (typeof avatars.choices)[number];
export type Who = (typeof photos.visibility.options)[number];
export type PhotoState = null | 'checking' | 'held' | 'shown' | { refused: string };
export type CoverUse = (typeof avatars.cover.choices)[number];
export interface MyPicture {
  use: Use; avatar: AvatarSpec | null; photo: PhotoState; who: Who; photoVersion: number;
  coverUse: CoverUse; cover: CoverSpec | null; coverPhoto: PhotoState; coverWho: Who; coverVersion: number;
}

const KEY = 'picture';
const empty: MyPicture = {
  use: avatars.defaultChoice as Use, avatar: null, photo: null, who: photos.visibility.default as Who, photoVersion: 0,
  coverUse: avatars.cover.defaultChoice as CoverUse, cover: null, coverPhoto: null, coverWho: photos.visibility.default as Who, coverVersion: 0,
};

/** This person's picture: kept on the phone for offline starts, refreshed from YuhShi when online. */
export function useMyPicture() {
  const { session, snap } = useApp();
  const [pic, setPic] = useState<MyPicture>(empty);
  const offline = snap.connection === 'offline';
  const userId = snap.me?.userId;

  useEffect(() => {
    let live = true;
    void session.kept<MyPicture>(KEY).then((p) => live && p && setPic({ ...empty, ...p }));
    return () => {
      live = false;
    };
  }, [session, userId]);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const [p, mine] = await Promise.all([
      session.api.get<{ chosen?: Use; avatar: AvatarSpec | null; cover?: { chosen?: CoverUse; spec: CoverSpec | null } }>(`/v1/people/${userId}/picture`),
      session.api.get<{ photos: { kind: string; status: string; reason: string | null }[]; settings: { profile: Who; cover: Who } }>('/v1/me/photos'),
    ]);
    if (!p.ok || !mine.ok) return;
    const state = (kind: string): PhotoState => {
      const ph = mine.data.photos.filter((x) => x.kind === kind).at(-1);
      return !ph ? null : ph.status === 'refused' ? { refused: ph.reason ?? 'other' } : (ph.status as 'checking' | 'held' | 'shown');
    };
    setPic((old) => {
      const next: MyPicture = {
        ...old,
        use: p.data.chosen ?? old.use, avatar: p.data.avatar ?? old.avatar, photo: state('profile'), who: mine.data.settings.profile,
        coverUse: p.data.cover?.chosen ?? old.coverUse, cover: p.data.cover?.spec ?? old.cover, coverPhoto: state('cover'), coverWho: mine.data.settings.cover,
      };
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

  const saveCover = useCallback(async (next: MyPicture) => {
    setPic(next);
    await session.keep(KEY, next);
    return session.queue('profile.cover_set', userId!, { use: next.coverUse, ...(next.cover ? { cover: next.cover } : {}) }, 'essential');
  }, [session, userId]);

  return { pic, setPic, save, saveCover, refresh, offline };
}

/** What to draw for this person on their own screens. */
export function useMyAvatarPicture(pic: MyPicture) {
  const { platform, snap, lite } = useApp();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  return useMemo(() => {
    if (pic.use === 'photo' && pic.photo === 'shown' && snap.me) {
      // YuhShi keeps each photo at several sizes; Lite asks for its smaller one (photos register).
      const uri = `${platform.apiBase}/v1/people/${snap.me.userId}/photos/profile?v=${pic.photoVersion}&w=${lite ? photos.kinds.profile.maxSidePxLite : photos.kinds.profile.maxSidePx}`;
      return { kind: 'photo' as const, uri, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) };
    }
    if ((pic.use === 'avatar' || pic.use === 'photo') && pic.avatar) return { kind: 'avatar' as const, spec: pic.avatar };
    return { kind: 'initials' as const };
  }, [pic, platform, snap.me, token, lite]);
}

/** The cover to draw on this person's own screens. */
export function useMyCover(pic: MyPicture) {
  const { platform, snap, lite } = useApp();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  return useMemo(() => {
    if (pic.coverUse === 'photo' && pic.coverPhoto === 'shown' && snap.me) {
      const uri = `${platform.apiBase}/v1/people/${snap.me.userId}/photos/cover?v=${pic.coverVersion}&w=${lite ? photos.kinds.cover.maxSidePxLite : photos.kinds.cover.maxSidePx}`;
      return { kind: 'photo' as const, uri, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) };
    }
    if ((pic.coverUse === 'yuhshi' || pic.coverUse === 'photo') && pic.cover) return { kind: 'yuhshi' as const, spec: pic.cover };
    return { kind: 'none' as const };
  }, [pic, platform, snap.me, token, lite]);
}

/** The person's colour for initials and the "none" cover: their avatar's head colour, else Spirit. */
export function myHue(pic: MyPicture): string {
  return (avatars.colours as Record<string, string>)[pic.avatar?.head ?? 'spirit']!;
}
