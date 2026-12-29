/**
 * Your picture (Master Blueprint L26, W3): photo, YuhShi avatar or initials, and the avatar maker.
 *
 * The choice and the avatar are saved on the phone first and sent through the outbox, so they work offline.
 * A photo is cropped square, shrunk (512 px, 256 on Lite) and re-encoded on the phone, which removes location
 * and device data, then checked by YuhShi before anyone else sees it (needs a connection, with an honest status).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { editPhoto } from '../create/host';
import type { WordKey } from '@yuhshi/i18n';
import { avatars, photos } from '@yuhshi/registers';
import type { CulturePattern } from '@yuhshi/registers/culture-art';
import { parts, space } from '@yuhshi/tokens';
import { SvgXml } from 'react-native-svg';
import { Avatar, Banner, Button, Choice, Icon, Text, avatarPartSvg, coverSvg, defaultAvatar, defaultCover, surpriseAvatar, surpriseCover, useTheme, type AvatarPart, type AvatarSpec, type CoverSpec } from '@yuhshi/ui';
import { AboutCulture } from '../components/AboutCulture';
import { useApp } from '../context';
import { useCulturePatterns, usePlaceOf } from '../culture-art';
import { isolate } from '../text-breaks';
import { useMyAvatarPicture, useMyPicture, type CoverUse, type PhotoState, type Use, type Who } from '../picture-state';
import { ProfileHeader } from '../components/ProfileHeader';
import { Padded, Page, Section } from '../components/Chrome';

/** Content under a section title (not rows): one stack step from the section line. */
function Block({ children }: { children: React.ReactNode }) {
  return <View style={{ paddingTop: parts.page.stackGap }}><Padded>{children}</Padded></View>;
}
import type { Navigate } from './Shell';
import { needOnline } from '../needs';

export function PictureScreen({ nav }: { nav: Navigate }) {
  const { w, session, snap, lite } = useApp();
  const { pic, setPic, save, refresh, offline } = useMyPicture();
  const picture = useMyAvatarPicture(pic);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<null | 'saved' | 'saved-offline' | 'failed'>(null);
  const name = snap.me?.displayName ?? snap.me?.username ?? '?';

  async function choose(use: Use) {
    if (use === 'avatar' && !pic.avatar) return nav.open('profile.avatar');
    const ok = await save({ ...pic, use });
    setNote(ok ? (offline ? 'saved-offline' : 'saved') : 'failed');
  }

  async function pickPhoto() {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (picked.canceled || !picked.assets[0]) return;
    // Cropped to the profile shape, shrunk and re-encoded in the editor (L27): nothing from the original file is kept.
    const edited = await editPhoto(picked.assets[0].uri, 'profile');
    if (!edited) return;
    setBusy(true);
    const r = await session.api.post<{ status: 'shown' | 'held' | 'checking' | 'refused'; reason?: string }>('/v1/me/photos', { kind: 'profile', data: edited });
    setBusy(false);
    if (!r.ok) return setNote('failed');
    const photo: PhotoState = r.data.status === 'refused' ? { refused: r.data.reason ?? 'other' } : r.data.status;
    const next = { ...pic, photo, use: r.data.status === 'refused' ? pic.use : ('photo' as Use), photoVersion: pic.photoVersion + 1 };
    if (r.data.status !== 'refused') await save(next);
    else setPic(next);
  }

  async function removePhoto() {
    setBusy(true);
    const r = await session.api.del('/v1/me/photos/profile');
    setBusy(false);
    if (!r.ok) return setNote('failed');
    await save({ ...pic, photo: null, use: pic.avatar ? 'avatar' : 'initials' });
  }

  async function setWho(who: Who) {
    const r = await session.api.post('/v1/me/photos/settings', { profile: who });
    if (r.ok) setPic({ ...pic, who });
    else setNote('failed');
  }

  const photoNote =
    pic.photo === 'checking' ? w.t('picture.checking') : pic.photo === 'held' ? w.t('picture.held') : pic.photo === 'shown' ? w.t('picture.ready')
      : pic.photo && typeof pic.photo === 'object' ? w.t('picture.refused', { reason: w.t((`picture.reason.${pic.photo.refused}` in REASONS ? `picture.reason.${pic.photo.refused}` : 'picture.reason.other') as WordKey) }) : null;

  return (
    <Page testID="picture">
      <Padded>
        <View style={{ alignItems: 'center', paddingVertical: space.md }}>
          <Avatar name={name} size={128} picture={picture} lite={lite} />
        </View>
        <Text variant="body.secondary" tone="secondary">{w.t('picture.intro')}</Text>
        {note === 'saved' ? <Banner tone="success" icon="check" message={w.t('picture.saved')} testID="picture-saved" /> : null}
        {note === 'saved-offline' ? <Banner tone="info" icon="saved-locally" message={w.t('picture.savedOffline')} testID="picture-saved" /> : null}
        {note === 'failed' ? <Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} action={{ label: w.t('common.tryAgain'), onPress: () => void refresh() }} /> : null}
        <Choice
          label={w.t('picture.title')}
          value={pic.use}
          onChange={(u) => void choose(u)}
          flush
          testID="picture-use"
          options={[
            { value: 'photo', label: w.t('picture.photo'), hint: w.t('picture.photoHint') },
            { value: 'avatar', label: w.t('picture.avatar'), hint: w.t('picture.avatarHint') },
            { value: 'initials', label: w.t('picture.initials'), hint: w.t('picture.initialsHint') },
          ]}
        />
      </Padded>

      {pic.use === 'photo' || pic.photo ? (
        <Section title={w.t('picture.photo')}>
          <Block>
            {offline ? <Banner tone="info" icon="offline" message={w.t('picture.offline')} testID="picture-offline" /> : null}
            {photoNote ? (
              <Banner tone={pic.photo === 'shown' ? 'success' : typeof pic.photo === 'object' ? 'warning' : 'info'} icon={pic.photo === 'shown' ? 'check' : typeof pic.photo === 'object' ? 'failed' : 'pending'} message={photoNote} testID="picture-photo-status" />
            ) : null}
            <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth label={pic.photo ? w.t('picture.changePhoto') : w.t('picture.choosePhoto')} loading={busy} onPress={() => void pickPhoto()} testID="picture-choose-photo" />
            {pic.photo && pic.photo !== 'checking' ? <Button fullWidth variant="ghost" label={w.t('picture.removePhoto')} disabled={busy} needs={[needOnline(w, offline ? 'offline' : 'online')]} onPress={() => void removePhoto()} testID="picture-remove-photo" /> : null}
            <Choice order={{ fixed: 'scale' }}
              label={w.t('picture.whoSees')}
              value={pic.who}
              onChange={(v) => void setWho(v)}
              flush
              testID="picture-who"
              options={photos.visibility.options.map((o) => ({ value: o, label: w.t(`picture.who.${o}` as WordKey), hint: w.t(`picture.who.${o}Hint` as WordKey) }))}
            />
          </Block>
        </Section>
      ) : null}

      <Section title={w.t('picture.avatar')}>
        <Block>
          <Button fullWidth variant="secondary" label={pic.avatar ? w.t('picture.editAvatar') : w.t('picture.makeAvatar')} onPress={() => nav.open('profile.avatar')} testID="picture-make-avatar" />
        </Block>
      </Section>
    </Page>
  );
}

const REASONS: Record<string, true> = Object.fromEntries(['nudity', 'sexual', 'gore', 'hate-symbol', 'contact-details', 'payment-details', 'sensitive-numbers'].map((r) => [`picture.reason.${r}`, true]));

/** One round option tile: a picture of the choice, a selected ring and tick (never colour alone), named for screen readers. */
function Tile({ label, selected, onPress, children, testID }: { label: string; selected: boolean; onPress: () => void; children: React.ReactNode; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={{ width: parts.tile.size, height: parts.tile.size, borderRadius: parts.tile.radius, padding: parts.tile.selectedBorder * 2, borderWidth: parts.tile.selectedBorder, borderColor: selected ? colors.brand.text : 'transparent' }}
    >
      {children}
      {selected ? (
        <View style={{ position: 'absolute', end: -2, bottom: -2, width: 20, height: 20, borderRadius: parts.tile.radius, backgroundColor: colors.brand.fill, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={16} color={colors.brand.onFill} />
        </View>
      ) : null}
    </Pressable>
  );
}

/** The same avatar or cover with one part changed; a plain pattern takes the place of a culture one. */
function withPart<T extends AvatarSpec | CoverSpec>(spec: T, part: string, option: string): T {
  const next = { ...spec, [part]: option };
  if (part === 'pattern') delete next.culture;
  return next;
}

/** Patterns drawn with people of a culture (avatars.v1.json culture), one place at a time. Nothing shows while there are none. */
function CulturePatterns({ value, onChange, tile }: { value: string | undefined; onChange: (c: { id: string; d: string }) => void; tile: (c: CulturePattern, selected: boolean, press: () => void) => ReactNode }) {
  const { w } = useApp();
  const all = useCulturePatterns();
  const { place, choose, options, shown } = usePlaceOf(all, value);
  const chosen = shown.find((c) => c.id === value);
  if (!all.length) return null;
  return (
    <View style={{ gap: space.sm, marginTop: space.md }} testID="culture-patterns">
      <Text variant="label.control">{w.t('lens.culture')}</Text>
      <Choice flush layout="menu" label={w.t('cultureArt.place')} options={options} value={place} onChange={choose} testID="culture-patterns-place" />
      <View accessibilityRole="radiogroup" accessibilityLabel={w.t('lens.culture')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: parts.tile.gap }}>
        {shown.map((c) => tile(c, c.id === value, () => onChange({ id: c.id, d: c.d })))}
      </View>
      {chosen ? <AboutCulture key={chosen.id} id={chosen.id} lines={[`${chosen.name} · ${chosen.origin}`, chosen.meaning, w.t('lens.by', { artist: isolate(chosen.artist) })]} /> : null}
    </View>
  );
}

export function AvatarMaker({ nav }: { nav: Navigate }) {
  const { w, snap, lite } = useApp();
  const { colors } = useTheme();
  const { pic, save, offline } = useMyPicture();
  const [spec, setSpec] = useState<AvatarSpec>(defaultAvatar);
  const [history, setHistory] = useState<AvatarSpec[]>([]);
  const [loaded, setLoaded] = useState(false);
  const name = snap.me?.displayName ?? snap.me?.username ?? '?';

  useEffect(() => {
    if (!loaded && pic.avatar) {
      setSpec(pic.avatar);
      setLoaded(true);
    }
  }, [pic.avatar, loaded]);

  const change = (next: AvatarSpec) => {
    setHistory((h) => [...h.slice(-19), spec]);
    setSpec(next);
  };
  const keys = Object.keys(avatars.parts) as (keyof typeof avatars.parts)[];
  const colours = avatars.colours as Record<string, string>;

  async function done() {
    await save({ ...pic, avatar: spec, use: pic.use === 'photo' && pic.photo === 'shown' ? 'photo' : 'avatar' });
    nav.back();
  }

  return (
    <Page testID="avatar-maker">
      <Padded>
        <View style={{ alignItems: 'center', paddingVertical: space.md }}>
          <Avatar name={name} size={128} picture={{ kind: 'avatar', spec }} lite={lite} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <View style={{ flexGrow: 1, flexBasis: 140 }}>
            <Button fullWidth variant="secondary" label={w.t('avatar.surprise')} onPress={() => change(surpriseAvatar())} testID="avatar-surprise" />
          </View>
          <View style={{ flexGrow: 1, flexBasis: 140 }}>
            <Button fullWidth variant="secondary" label={w.t('avatar.undo')} disabled={!history.length} onPress={() => { setSpec(history.at(-1)!); setHistory((h) => h.slice(0, -1)); }} testID="avatar-undo" />
          </View>
        </View>
      </Padded>
      {keys.map((k) => (
        <Section key={k} title={w.t(`avatar.part.${k}` as WordKey)}>
          <Block>
            <View accessibilityRole="radiogroup" accessibilityLabel={w.t(`avatar.part.${k}` as WordKey)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: parts.tile.gap }}>
              {(avatars.parts[k].options as readonly string[]).map((o) => {
                // Ring options have their own names, so the flat orbit ring is never read as the colour Blue (owner, 2026-12-10).
                const label = w.t((k === 'ring' && o !== 'none' ? `avatar.option.ring.${o}` : `avatar.option.${o}`) as WordKey);
                // A plain pattern takes the place of a culture one, and the other way round.
                const selected = spec[k] === o && !(k === 'pattern' && spec.culture);
                const swatch = k === 'head' ? colours[o] : null;
                return (
                  <Tile key={o} label={label} selected={selected} onPress={() => change(withPart(spec, k, o))} testID={`avatar-${k}-${o}`}>
                    {swatch ? (
                      <View style={{ flex: 1, borderRadius: parts.tile.radius, backgroundColor: swatch, borderWidth: parts.control.borderWidth, borderColor: colors.border.control }} />
                    ) : (
                      // A close-up of just this part (owner, 2026-12-10): the whole avatar at this size made every option look alike.
                      <View style={{ flex: 1, borderRadius: parts.tile.radius, overflow: 'hidden' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                        <SvgXml xml={avatarPartSvg(withPart(spec, k, o), k as AvatarPart, { id: `t-${k}-${o}` })} width="100%" height="100%" />
                      </View>
                    )}
                  </Tile>
                );
              })}
            </View>
            {k === 'pattern' ? <CulturePatterns value={spec.culture?.id} onChange={(culture) => change({ ...spec, pattern: 'none', culture })} tile={(c, selected, press) => (
              <Tile key={c.id} label={c.name} selected={selected} onPress={press} testID={`avatar-culture-${c.id}`}>
                <View style={{ flex: 1, borderRadius: parts.tile.radius, overflow: 'hidden' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <SvgXml xml={avatarPartSvg({ ...spec, pattern: 'none', culture: { id: c.id, d: c.d } }, 'pattern', { id: `t-${c.id}` })} width="100%" height="100%" />
                </View>
              </Tile>
            )} /> : null}
          </Block>
        </Section>
      ))}
      <Padded>
        {offline ? <Text variant="meta.footnote" tone="secondary">{w.t('picture.savedOffline')}</Text> : null}
        <Button fullWidth label={w.t('avatar.save')} onPress={() => void done()} testID="avatar-save" />
      </Padded>
    </Page>
  );
}

/** A wide option tile for cover parts: a slice of the cover it makes, a selected ring and tick, named for screen readers. */
function WideTile({ label, selected, onPress, spec, testID }: { label: string; selected: boolean; onPress: () => void; spec: CoverSpec; testID?: string }) {
  const { colors } = useTheme();
  const { lite } = useApp();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={{ width: parts.tile.wideWidth, height: parts.tile.wideHeight, borderRadius: parts.tile.wideRadius, padding: parts.tile.selectedBorder * 2, borderWidth: parts.tile.selectedBorder, borderColor: selected ? colors.brand.text : 'transparent' }}
    >
      <View style={{ flex: 1, borderRadius: parts.tile.wideRadius - parts.tile.selectedBorder, overflow: 'hidden' }}>
        <SvgXml xml={coverSvg(spec, { lite: true, id: `t${testID ?? ''}` })} width="100%" height="100%" preserveAspectRatio="xMidYMid slice" />
      </View>
      {selected ? (
        <View style={{ position: 'absolute', end: -2, bottom: -2, width: 20, height: 20, borderRadius: parts.tile.radius, backgroundColor: colors.brand.fill, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={16} color={colors.brand.onFill} />
        </View>
      ) : null}
    </Pressable>
  );
}

/** The cover (L26): a cover photo, a YuhShi cover made here, or none; who sees the photo; previewed with the picture over it. */
export function CoverScreen() {
  const { w, session, lite } = useApp();
  const { pic, setPic, saveCover, refresh, offline } = useMyPicture();
  const [spec, setSpec] = useState<CoverSpec>(defaultCover);
  const [history, setHistory] = useState<CoverSpec[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<null | 'saved' | 'saved-offline' | 'failed'>(null);

  useEffect(() => {
    if (!loaded && pic.cover) {
      setSpec(pic.cover);
      setLoaded(true);
    }
  }, [pic.cover, loaded]);

  const change = (next: CoverSpec) => {
    setHistory((h) => [...h.slice(-19), spec]);
    setSpec(next);
  };
  const done = async (next: typeof pic) => {
    const ok = await saveCover(next);
    setNote(ok ? (offline ? 'saved-offline' : 'saved') : 'failed');
  };

  async function choose(use: CoverUse) {
    await done({ ...pic, coverUse: use, cover: use === 'yuhshi' ? spec : pic.cover });
  }

  async function pickPhoto() {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (picked.canceled || !picked.assets[0]) return;
    // Cropped to the cover shape, shrunk and re-encoded in the editor (L27): nothing from the original file is kept.
    const edited = await editPhoto(picked.assets[0].uri, 'cover');
    if (!edited) return;
    setBusy(true);
    const r = await session.api.post<{ status: 'shown' | 'held' | 'checking' | 'refused'; reason?: string }>('/v1/me/photos', { kind: 'cover', data: edited });
    setBusy(false);
    if (!r.ok) return setNote('failed');
    const coverPhoto: PhotoState = r.data.status === 'refused' ? { refused: r.data.reason ?? 'other' } : r.data.status;
    const next = { ...pic, coverPhoto, coverUse: r.data.status === 'refused' ? pic.coverUse : ('photo' as CoverUse), coverVersion: pic.coverVersion + 1 };
    if (r.data.status !== 'refused') await done(next);
    else setPic(next);
  }

  async function removePhoto() {
    setBusy(true);
    const r = await session.api.del('/v1/me/photos/cover');
    setBusy(false);
    if (!r.ok) return setNote('failed');
    await done({ ...pic, coverPhoto: null, coverUse: pic.cover ? 'yuhshi' : 'none' });
  }

  async function setWho(coverWho: Who) {
    const r = await session.api.post('/v1/me/photos/settings', { cover: coverWho });
    if (r.ok) setPic({ ...pic, coverWho });
    else setNote('failed');
  }

  const status = pic.coverPhoto;
  const statusWords =
    status === 'checking' ? w.t('picture.checking') : status === 'held' ? w.t('picture.held') : status === 'shown' ? w.t('picture.ready')
      : status && typeof status === 'object' ? w.t('picture.refused', { reason: w.t((`picture.reason.${status.refused}` in REASONS ? `picture.reason.${status.refused}` : 'picture.reason.other') as WordKey) }) : null;
  const keys = Object.keys(avatars.cover.parts) as (keyof typeof avatars.cover.parts)[];

  return (
    <Page testID="cover">
      <Padded>
        {/* The preview shows the cover being made, with the picture where it sits. */}
        <ProfileHeader pic={pic} override={pic.coverUse === 'yuhshi' || history.length ? { coverUse: 'yuhshi', cover: spec } : {}} />
        <Text variant="body.secondary" tone="secondary">{w.t('cover.intro')}</Text>
        {note === 'saved' ? <Banner tone="success" icon="check" message={w.t('picture.saved')} testID="cover-saved" /> : null}
        {note === 'saved-offline' ? <Banner tone="info" icon="saved-locally" message={w.t('picture.savedOffline')} testID="cover-saved" /> : null}
        {note === 'failed' ? <Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} action={{ label: w.t('common.tryAgain'), onPress: () => void refresh() }} /> : null}
        <Choice
          label={w.t('cover.title')}
          value={pic.coverUse}
          onChange={(u) => void choose(u)}
          flush
          testID="cover-use"
          options={[
            { value: 'photo', label: w.t('cover.photo'), hint: w.t('cover.photoHint') },
            { value: 'yuhshi', label: w.t('cover.yuhshi'), hint: w.t('cover.yuhshiHint') },
            { value: 'none', label: w.t('cover.none'), hint: w.t('cover.noneHint') },
          ]}
        />
      </Padded>

      {pic.coverUse === 'photo' || pic.coverPhoto ? (
        <Section title={w.t('cover.photo')}>
          <Block>
            {offline ? <Banner tone="info" icon="offline" message={w.t('picture.offline')} testID="cover-offline" /> : null}
            {statusWords ? <Banner tone={status === 'shown' ? 'success' : typeof status === 'object' ? 'warning' : 'info'} icon={status === 'shown' ? 'check' : typeof status === 'object' ? 'failed' : 'pending'} message={statusWords} testID="cover-photo-status" /> : null}
            <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth label={pic.coverPhoto ? w.t('cover.changePhoto') : w.t('cover.choosePhoto')} loading={busy} onPress={() => void pickPhoto()} testID="cover-choose-photo" />
            {pic.coverPhoto && pic.coverPhoto !== 'checking' ? <Button fullWidth variant="ghost" label={w.t('cover.removePhoto')} disabled={busy} needs={[needOnline(w, offline ? 'offline' : 'online')]} onPress={() => void removePhoto()} testID="cover-remove-photo" /> : null}
            <Choice order={{ fixed: 'scale' }}
              label={w.t('cover.whoSees')}
              value={pic.coverWho}
              onChange={(v) => void setWho(v)}
              flush
              testID="cover-who"
              options={photos.visibility.options.map((o) => ({ value: o, label: w.t(`picture.who.${o}` as WordKey), hint: w.t(`picture.who.${o}Hint` as WordKey) }))}
            />
          </Block>
        </Section>
      ) : null}

      <Section title={w.t('cover.maker')}>
        <Block>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <View style={{ flexGrow: 1, flexBasis: 140 }}>
              <Button fullWidth variant="secondary" label={w.t('avatar.surprise')} onPress={() => change(surpriseCover())} testID="cover-surprise" />
            </View>
            <View style={{ flexGrow: 1, flexBasis: 140 }}>
              <Button fullWidth variant="secondary" label={w.t('avatar.undo')} disabled={!history.length} onPress={() => { setSpec(history.at(-1)!); setHistory((h) => h.slice(0, -1)); }} testID="cover-undo" />
            </View>
          </View>
        </Block>
      </Section>
      {keys.map((k) => (
        <Section key={k} title={w.t(`cover.part.${k}` as WordKey)}>
          <Block>
            <View accessibilityRole="radiogroup" accessibilityLabel={w.t(`cover.part.${k}` as WordKey)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: parts.tile.gap }}>
              {(avatars.cover.parts[k].options as readonly string[]).map((o) => (
                <WideTile key={o} label={w.t(`avatar.option.${o}` as WordKey)} selected={spec[k] === o && !(k === 'pattern' && spec.culture)} onPress={() => change(withPart(spec, k, o))} spec={withPart(spec, k, o)} testID={`cover-${k}-${o}`} />
              ))}
            </View>
            {k === 'pattern' ? <CulturePatterns value={spec.culture?.id} onChange={(culture) => change({ ...spec, pattern: 'none', culture })} tile={(c, selected, press) => (
              <WideTile key={c.id} label={c.name} selected={selected} onPress={press} spec={{ ...spec, pattern: 'none', culture: { id: c.id, d: c.d } }} testID={`cover-culture-${c.id}`} />
            )} /> : null}
          </Block>
        </Section>
      ))}
      <Padded>
        <Button fullWidth label={w.t('cover.save')} onPress={() => void done({ ...pic, coverUse: pic.coverUse === 'photo' && pic.coverPhoto === 'shown' ? 'photo' : 'yuhshi', cover: spec })} testID="cover-save" />
      </Padded>
    </Page>
  );
}
