/**
 * YuhShi's own camera for a writing bar (owner, 2026-12-24: "Go", to the camera that knows when it records): holding
 * the camera icon in YuhComments, YuhChat, YuhYarn replies and YuhTurns opens it. One button, WhatsApp's way: a tap
 * takes a photo, a hold records a video for as long as it is held (up to the clip's length); with a mouse, keyboard or
 * TV, Photo and Record are two tiles. Because YuhShi records here itself, the people you write to see the coral
 * "recording a video" spark only while you really record (`onDoing`). The pass-through parts as on the ＋ camera
 * (rule 28). When the camera is blocked or missing, it says so with Try again or Open Settings, and the phone's own
 * camera stays one tap away. The photo or video then goes to the bar's photo or video tool, checked and sent as before.
 */
import { useEffect, useRef, useState } from 'react';
import { Modal, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { media } from '@yuhshi/registers/media';
import { parts, space } from '@yuhshi/tokens';
import { Button, KeyboardRoom, OnVideo, PassThroughScrims, PassThroughTile, PassThroughTools, RailButton, Text, useCinema, useInputKind, useSpacing } from '@yuhshi/ui';
import { useApp } from '../../context';
import { useReducedMotion } from '../../reduced-motion';
import { CameraFrame, CameraOff, RecordButton } from './Create';
import { useCamera, type Recorded } from './device';

const CLIP_SECONDS = (media.kinds as unknown as { clip: { maxSeconds: number } }).clip.maxSeconds;

/** What the camera hands back: the same shape the bar's photo and video tools take from the phone's own pickers. */
export type Taken = { uri: string; type: 'image' | 'video'; mimeType: string; fileName: string; duration: number | null; width: number; height: number };

export type QuickDoing = 'photo' | 'video' | null;

/** Words on the picture take the picture's own colours (inside `OnVideo`), the same as its tiles. */
function OnPictureText({ variant, children, testID, live }: { variant: 'label.control' | 'meta.footnote'; children: string; testID?: string; live?: boolean }) {
  const cinema = useCinema();
  return (
    <Text variant={variant} color={cinema.ink} align="center" style={parts.rail.textShadow} {...(live ? { accessibilityLiveRegion: 'polite' as const } : {})} {...(testID ? { testID } : {})}>
      {children}
    </Text>
  );
}

function takenOf(r: Recorded, kind: 'image' | 'video'): Taken | null {
  const uri = r.uri ?? (r.blob && typeof URL !== 'undefined' ? URL.createObjectURL(r.blob) : null);
  if (!uri) return null;
  const ext = kind === 'image' ? 'jpg' : r.type.includes('mp4') ? 'mp4' : 'webm';
  return { uri, type: kind, mimeType: r.type, fileName: `yuhshi-${kind}.${ext}`, duration: kind === 'video' ? Math.round(r.seconds * 1000) : null, width: 0, height: 0 };
}

export function QuickCamera({ open, onClose, onTaken, onDoing, onPhoneCamera }: {
  open: boolean;
  onClose: () => void;
  onTaken: (t: Taken) => void;
  /** What the people you write to may see: choosing (open) or recording a video; null when it closes. */
  onDoing?: (d: QuickDoing) => void;
  /** The phone's own camera, for when YuhShi's can't open. */
  onPhoneCamera: () => void;
}) {
  const { w, hidden } = useApp();
  const insets = useSafeAreaInsets();
  const { edge } = useSpacing();
  const reduced = useReducedMotion();
  const buttons = useInputKind().buttons;
  const camera = useCamera(open);
  // On wide screens the picture keeps the ＋ camera's upright column; on phones it fills the screen.
  const { width, height } = useWindowDimensions();
  const column = width > height ? Math.min(width, Math.round(height * parts.camera.columnRatio)) : width;
  const [recording, setRecording] = useState(false);
  const [used, setUsed] = useState(0);
  const started = useRef<number | null>(null);

  useEffect(() => {
    onDoing?.(open ? (recording ? 'video' : 'photo') : null);
  }, [open, recording, onDoing]);
  // The clip's length is the most a hold records; the ring fills as it goes.
  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      const s = started.current ? (Date.now() - started.current) / 1000 : 0;
      setUsed(s);
      if (s >= CLIP_SECONDS) void finish();
    }, 200);
    return () => clearInterval(id);
  });

  const close = () => {
    if (recording) void camera.stop();
    setRecording(false);
    started.current = null;
    onClose();
  };
  // Quick hide turns the camera and microphone off at once and leaves nothing half taken (rule "permissions").
  useEffect(() => {
    if (hidden && open) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, open]);
  const photo = async () => {
    if (recording) return;
    const r = await camera.snap();
    const t = r && takenOf(r, 'image');
    if (!t) return;
    onClose();
    onTaken(t);
  };
  const begin = () => {
    if (recording || !camera.start()) return;
    started.current = Date.now();
    setUsed(0);
    setRecording(true);
  };
  async function finish() {
    if (!recording) return;
    setRecording(false);
    started.current = null;
    const r = await camera.stop();
    const t = r && r.seconds >= 0.5 ? takenOf(r, 'video') : null;
    if (!t) return;
    onClose();
    onTaken(t);
  }
  const ready = camera.state === 'on';

  return (
    <Modal visible={open} transparent={false} animationType={reduced ? 'none' : 'fade'} onRequestClose={close} statusBarTranslucent>
      <KeyboardRoom>
      <OnVideo>
        <CameraFrame column={column}>
        <View style={{ flex: 1 }} testID="quick-camera">
          {camera.surface}
          <PassThroughScrims />
          <View style={{ flex: 1, paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.md, paddingHorizontal: edge, justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <RailButton icon="close" accessibilityLabel={w.t('common.close')} onPress={close} testID="quick-camera-close" />
              {recording ? (
                <OnPictureText variant="label.control" live testID="quick-camera-recording">{w.t('quickCamera.recording', { seconds: Math.floor(used) })}</OnPictureText>
              ) : null}
            </View>
            {camera.state === 'off' || camera.state === 'none' ? (
              <View style={{ alignItems: 'center', gap: space.sm }}>
                <CameraOff state={camera.state} onRetry={camera.retry} />
                <Button size="sm" variant="secondary" icon="camera" label={w.t('quickCamera.phoneCamera')} onPress={() => { close(); onPhoneCamera(); }} testID="quick-camera-phone" />
              </View>
            ) : null}
            <View style={{ gap: space.md, alignItems: 'center' }}>
              {ready && !recording ? <OnPictureText variant="meta.footnote">{w.t(buttons ? 'quickCamera.hintButtons' : 'quickCamera.hint')}</OnPictureText> : null}
              <View style={{ alignSelf: 'stretch' }}>
                <PassThroughTools testID="quick-camera-tools">
                  <PassThroughTile icon="flip-camera" label={w.t('quickCamera.flip')} onPress={camera.flip} compactIcon testID="quick-camera-flip" />
                  {buttons ? <PassThroughTile icon="camera" label={w.t('quickCamera.photo')} onPress={() => void photo()} testID="quick-camera-photo" /> : null}
                  <RecordButton
                    colour="pulse"
                    recording={recording}
                    fraction={Math.min(1, used / CLIP_SECONDS)}
                    disabled={!ready}
                    onPress={() => (recording ? void finish() : buttons ? begin() : void photo())}
                    onHoldStart={begin}
                    onHoldEnd={() => void finish()}
                    modeName={w.t('quickCamera.video')}
                    used={used}
                    length={CLIP_SECONDS}
                    label={buttons ? w.t('quickCamera.record') : w.t('quickCamera.shutter')}
                    hint={w.t(buttons ? 'quickCamera.recordHint' : 'quickCamera.shutterHint')}
                    testID="quick-camera-shutter"
                  />
                </PassThroughTools>
              </View>
            </View>
          </View>
        </View>
        </CameraFrame>
      </OnVideo>
      </KeyboardRoom>
    </Modal>
  );
}
