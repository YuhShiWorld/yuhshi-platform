import { Pressable, View } from 'react-native';
import { parts, space } from '@yuhshi/tokens';
import { Avatar, Cover, PersonName, useTheme, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { myHue, useMyAvatarPicture, useMyCover, type MyPicture } from '../picture-state';

/**
 * The profile header (L26): the cover, with the picture over its lower start corner (lower right in Arabic),
 * and the names beside it. The same on the Profile and in the Picture and Cover previews.
 */
export function ProfileHeader({ pic, onCover, onPicture, override }: { pic: MyPicture; onCover?: () => void; onPicture?: () => void; override?: Partial<MyPicture> }) {
  const { edge } = useSpacing();
  const { w, snap, lite } = useApp();
  const { colors } = useTheme();
  const shown = { ...pic, ...override };
  const picture = useMyAvatarPicture(shown);
  const cover = useMyCover(shown);
  const me = snap.me;
  const h = parts.profileHeader;
  const coverPart = <Cover picture={cover} hue={myHue(shown)} lite={lite} />;
  const avatar = <Avatar name={me?.displayName ?? me?.username ?? '?'} size={h.avatarSize as 72} picture={picture} hue={myHue(shown)} lite={lite} />;
  return (
    <View>
      {onCover ? (
        <Pressable accessibilityRole="button" accessibilityLabel={w.t('cover.title')} accessibilityHint={w.t('cover.hint')} onPress={onCover} testID="profile-cover">{coverPart}</Pressable>
      ) : coverPart}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: space.lg, marginTop: -h.overlap, paddingStart: edge }}>
        <View style={{ borderRadius: parts.tile.radius, borderWidth: h.ring, borderColor: colors.background.main }}>
          {onPicture ? (
            <Pressable accessibilityRole="button" accessibilityLabel={w.t('picture.title')} accessibilityHint={w.t('picture.hint')} onPress={onPicture} testID="profile-avatar">{avatar}</Pressable>
          ) : avatar}
        </View>
        {/* The name starts below the cover's edge, never across it. At large text it moves under the picture instead of breaking mid-word. */}
        <View style={{ paddingTop: h.overlap + space.xs, flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, minWidth: 0 }}>
          <PersonName displayName={me?.displayName ?? null} username={me?.username ?? null} fallback={w.t('profile.noName')} size="section" />
        </View>
      </View>
    </View>
  );
}
