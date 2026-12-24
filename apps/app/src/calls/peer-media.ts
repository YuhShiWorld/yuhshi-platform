/**
 * The picture and sound of a two-person call (build session M1): one line each way for sound and for picture, made
 * once. Turning the camera on later, or Quick hide shutting it, only swaps what goes through, so the call never starts
 * again and never drops.
 */
type Lines = { audio: RTCRtpTransceiver | null; video: RTCRtpTransceiver | null };
const lines = (pc: RTCPeerConnection): Lines => {
  const of = (kind: 'audio' | 'video') => pc.getTransceivers().find((t) => t.receiver.track.kind === kind) ?? null;
  return { audio: of('audio'), video: of('video') };
};
/** Before the offer, on the side that makes it. */
export function offerLines(pc: RTCPeerConnection): void {
  pc.addTransceiver('audio', { direction: 'sendrecv' });
  pc.addTransceiver('video', { direction: 'sendrecv' });
}
/** After the offer came and before the answer, on the other side: both ways, also with nothing to send yet. */
export function answerLines(pc: RTCPeerConnection): void {
  for (const t of pc.getTransceivers()) t.direction = 'sendrecv';
}
/** What goes through now: your stream, or nothing. */
export async function sendMedia(pc: RTCPeerConnection, stream: MediaStream | null): Promise<void> {
  const l = lines(pc);
  await Promise.all([l.audio?.sender.replaceTrack(stream?.getAudioTracks()[0] ?? null), l.video?.sender.replaceTrack(stream?.getVideoTracks()[0] ?? null)].map((p) => p?.catch(() => undefined)));
}
/** What comes in: always the same two tracks. */
export const receivedMedia = (pc: RTCPeerConnection): MediaStream => new MediaStream(pc.getReceivers().map((r) => r.track));

type Room = { localParticipant: { publishTrack: (t: MediaStreamTrack, o?: { simulcast?: boolean }) => Promise<unknown>; unpublishTrack: (t: MediaStreamTrack, stop?: boolean) => Promise<unknown> } };
/** The same for a room on the group server: what was sent goes, what is open now is sent, one change after another. */
export function roomSender(room: Room): (stream: MediaStream | null) => void {
  let sent: MediaStreamTrack[] = [];
  let queue: Promise<unknown> = Promise.resolve();
  return (stream) => {
    const next = stream?.getTracks() ?? [];
    queue = queue.then(async () => {
      for (const t of sent.filter((x) => !next.includes(x))) await room.localParticipant.unpublishTrack(t, false);
      for (const t of next.filter((x) => !sent.includes(x) && x.readyState === 'live')) await room.localParticipant.publishTrack(t, { simulcast: t.kind === 'video' });
      sent = next;
    }).catch(() => undefined);
  };
}
