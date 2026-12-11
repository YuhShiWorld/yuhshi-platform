/** One list of files across YuhShi (owner, 2026-12-11; registers/media.v1.json). */
import { describe, expect, it } from 'vitest';
import { exchanges, photos } from '../src/index';
import { video } from '../src/video';
import { acceptFor, media, pickedOk } from '../src/media';

const K = media.kinds;

describe('one list of files (owner, 2026-12-11)', () => {
  it('is the list Marvo chose: photos, voice notes, audio files, clips and posted videos, never documents', () => {
    expect(K.photo.picked).toEqual(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
    expect(K.photo.pickedMaxBytes).toBe(8 * 1024 * 1024);
    expect(K.photo.keptBytes).toEqual({ min: 150 * 1024, max: 400 * 1024 });
    expect(K.voiceNote.maxSeconds).toBe(240);
    expect(K.audioFile.pickedExtensions).toEqual(['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac']);
    expect([K.audioFile.maxSeconds, K.audioFile.pickedMaxBytes / 1048576, K.audioFile.keptMaxBytes / 1048576]).toEqual([240, 20, 3]);
    // 96 kbps for the longest file fits what is kept.
    expect((K.audioFile.keptBitrateKbps * 1000 * K.audioFile.maxSeconds) / 8).toBeLessThanOrEqual(K.audioFile.keptMaxBytes);
    expect(K.clip.picked).toEqual(['video/mp4', 'video/webm', 'video/quicktime']);
    expect([K.clip.maxSeconds, K.clip.maxBytes / 1048576, K.clip.maxHeight, K.clip.liteHeight]).toEqual([180, 32, 1080, 720]);
    expect(media.documents).toBe(false);
    for (const k of Object.values(K) as { picked?: string[] }[]) for (const t of k.picked ?? []) expect(t).toMatch(/^(image|audio|video)\//);
  });

  it('every other register carries the same numbers', () => {
    expect(photos.accepted.types).toEqual(K.photo.sent);
    expect(photos.accepted.pickedMaxBytes).toBe(K.photo.pickedMaxBytes);
    expect(photos.accepted.pickedMaxSidePx).toBe(K.photo.pickedMaxSidePx);
    expect(photos.accepted.maxMegapixels).toBe(K.photo.maxMegapixels);
    expect(photos.accepted.keptAs).toBe(K.photo.keptAs);
    for (const kind of Object.values(photos.kinds) as { maxBytes?: number }[]) if (kind.maxBytes) expect(kind.maxBytes).toBeLessThanOrEqual(K.photo.keptBytes.max);
    expect(exchanges.voice.types).toEqual(K.voiceNote.sent);
    expect([exchanges.voice.maxSeconds, exchanges.voice.maxBytes, exchanges.voice.bitrateKbps]).toEqual([K.voiceNote.maxSeconds, K.voiceNote.maxBytes, K.voiceNote.bitrateKbps]);
    expect(exchanges.video.types).toEqual(K.clip.sent);
    expect([exchanges.video.maxSeconds, exchanges.video.maxBytes]).toEqual([K.clip.maxSeconds, K.clip.maxBytes]);
    expect(Object.fromEntries(video.formats.map((f) => [f.id, { maxSeconds: f.maxSeconds, uploadMaxBytes: f.uploadMaxBytes }]))).toEqual(K.posted.formats);
    expect(video.comments.attachments.documents).toBe(false);
  });

  it('gives pickers one filter and checks picked files by type or ending', () => {
    expect(acceptFor('audioFile')).toContain('audio/mpeg');
    expect(acceptFor('audioFile')).toContain('.flac');
    expect(acceptFor('photo').split(',')).toContain('.heic');
    expect(pickedOk('audioFile', { type: 'audio/mpeg' })).toBe(true);
    expect(pickedOk('audioFile', { type: '', name: 'Song.M4A' })).toBe(true);
    expect(pickedOk('audioFile', { type: 'application/pdf', name: 'notes.pdf' })).toBe(false);
    expect(pickedOk('clip', { type: 'video/quicktime' })).toBe(true);
    expect(pickedOk('photo', { type: 'image/gif', name: 'a.gif' })).toBe(false);
  });
});
