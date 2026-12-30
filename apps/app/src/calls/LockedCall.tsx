/**
 * A call answered on a locked phone (registers/calls.v1.json incoming.locked): the pictures, your microphone and camera,
 * the sound, Leave and Unlock. Whoever holds the phone reaches nothing else of YuhShi: no messages, gifts, apps, notes or
 * profiles. The check-ins stay, since they are there for safety. Unlocked, the whole call is back by itself.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { brand, cinemaFor, iconSize, parts, space } from '@yuhshi/tokens';
import { Avatar, Button, KeyboardRoom, KeyboardScroll, OnVideo, PassThroughBar, PassThroughPill, PassThroughScrims, PassThroughTile, PassThroughTools, RailButton, Text, threadHue, useReducedMotion, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { MediaDot } from '../components/PermissionsHost';
import { OverCall } from './over';
import { unlockPhone } from './phone';
import { VideoTile } from './VideoTile';

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function LockedCall({ title, kind, since, people, self, mirror, soundOn, micOn, camOn, onMic, onCamera, onSound, onLeave, check }: {
  /** Who it is with; null where the person hides names on a locked phone. */
  title: string | null;
  kind: string;
  since: number | null;
  people: { id: string; name: string; stream: MediaStream | null }[];
  self: MediaStream | null;
  mirror: boolean;
  soundOn: boolean;
  micOn: boolean;
  camOn: boolean;
  onMic: () => void;
  onCamera: () => void;
  onSound: () => void;
  onLeave: () => void;
  check: ReactNode;
}) {
  const { w } = useApp();
  const cinema = cinemaFor('dark');
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { edge, compact } = useSpacing();
  const [, beat] = useState(0);
  // With more than one other person the pictures end where the tools begin, so nobody sits behind a button.
  const [foot, setFoot] = useState(0);
  useEffect(() => {
    const t = setInterval(() => beat((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const one = people.length === 1;
  const said = title ?? w.t('phone.onCall');
  const nameOf = (p: { name: string }) => (title === null ? w.t('video.someone') : p.name);
  return (
    <Modal visible transparent={false} animationType={reduced ? 'none' : 'fade'} onRequestClose={unlockPhone} statusBarTranslucent>
      <KeyboardRoom style={{ backgroundColor: cinema.background }} testID="locked-call" accessibilityViewIsModal role="dialog" aria-modal accessibilityLabel={said}>
        <OnVideo>
          <View style={{ position: 'absolute', top: one ? 0 : insets.top + 64, bottom: one ? 0 : foot, start: 0, end: 0, flexDirection: 'row', flexWrap: 'wrap' }}>
            {people.map((p) => (
              <View key={p.id} style={{ flexGrow: 1, flexBasis: people.length > 2 ? '50%' : '100%', minHeight: people.length > 2 ? `${Math.floor(100 / Math.ceil(people.length / 2))}%` : one ? '100%' : '50%' }}>
                {p.stream ? <VideoTile stream={p.stream} muted={!soundOn} soft={false} label={w.t('now.theirPicture', { name: nameOf(p) })} testID={`locked-${p.id}`} /> : (
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Avatar name={title === null ? 'YuhShi' : p.name.replace(/[\u2066-\u2069]/g, '')} size={people.length > 2 ? 56 : 96} hue={title === null ? brand.spirit : threadHue(p.id)} /></View>
                )}
              </View>
            ))}
          </View>
          <PassThroughScrims />
          <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.sm, paddingHorizontal: edge, justifyContent: 'space-between' }} pointerEvents="box-none">
            <PassThroughBar start={<RailButton icon="close" size={iconSize.md + 4} accessibilityLabel={w.t('call.leave')} onPress={onLeave} testID="locked-leave" />}>
              <PassThroughPill label={said} detail={since === null ? kind : `${kind} · ${clock(Date.now() - since)}`} testID="locked-who" />
            </PassThroughBar>
            <KeyboardScroll style={{ flex: 1, minHeight: 0, marginVertical: space.sm }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: space.sm }} showsVerticalScrollIndicator={false}>
              {check}
            </KeyboardScroll>
            {camOn && self && !compact ? (
              <View style={{ alignSelf: 'flex-end', width: 96, height: 128, marginBottom: space.sm, borderRadius: parts.card.radius, overflow: 'hidden', borderWidth: 1, borderColor: cinema.glassBorder }}>
                <VideoTile stream={self} muted mirror={mirror} soft={false} label={w.t('now.yourPicture')} testID="locked-self" />
                <MediaDot />
              </View>
            ) : null}
            <View style={{ gap: space.md }} onLayout={(e) => setFoot(e.nativeEvent.layout.height + insets.bottom + space.lg)}>
              <PassThroughTools testID="locked-tools">
                <PassThroughTile icon={micOn ? 'audio' : 'mic-off'} label={w.t('call.mic')} accessibilityLabel={w.t(micOn ? 'call.micOff' : 'call.micOn')} onPress={onMic} compactIcon testID="locked-mic" />
                <PassThroughTile icon={camOn ? 'video' : 'camera-off'} label={w.t('call.camera')} accessibilityLabel={w.t(camOn ? 'call.cameraOff' : 'call.cameraOn')} onPress={onCamera} compactIcon testID="locked-camera" />
                <PassThroughTile icon={soundOn ? 'sound' : 'sound-off'} label={w.t('call.sound')} accessibilityLabel={w.t(soundOn ? 'call.soundOff' : 'call.soundOn')} onPress={onSound} compactIcon testID="locked-sound" />
              </PassThroughTools>
              <View style={{ alignItems: 'center', gap: space.xs }}>
                <View style={{ flexDirection: 'row' }}><Button size="sm" variant="secondary" icon="lock" label={w.t('phone.unlock')} onPress={() => unlockPhone()} testID="locked-unlock" /></View>
                <Text variant="meta.footnote" color={cinema.ink} align="center">{w.t('phone.unlockLine')}</Text>
              </View>
            </View>
          </View>
          <OverCall />
        </OnVideo>
      </KeyboardRoom>
    </Modal>
  );
}
