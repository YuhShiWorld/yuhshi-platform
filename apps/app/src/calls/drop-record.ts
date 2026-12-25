/**
 * Recording a call for YuhDrop (open build list B8, B9; owner, 2026-12-23: option A; registers/video.v1.json drops).
 *
 * While a call records, each phone records only its own person: the clear recording (picture and sound) and, at the
 * same time, a small blurred, silent copy drawn from the same camera (at most `cover.maxSide` on its long side). Both
 * stay on this phone until the person who started the call drops it; then this phone sends the blurred copy (asking
 * first on mobile data) and sends the clear recording only when its person says yes. YuhShi's server never encodes
 * anything. A recording that is never dropped is forgotten after `keepUndroppedDays`.
 *
 * Browsers record with MediaRecorder; the phone apps record with their device builds (rule 47: `canRecord` says so).
 */
import { fromKept, toKept, type KeptFile } from '../kept-file';
import { useCallback, useEffect, useRef, useState } from 'react';
import { video as VIDEO } from '@yuhshi/registers/video';
import type { Api, ApiResult } from '../api';
import { browserCan, pictureType, recordType } from '../record-types';

export type DropKind = 'yuhhop' | 'yuhpub' | 'yuhgo' | 'g-yuhgo';
const RULES = (VIDEO as unknown as { drops: { cover: { maxSide: number }; keepUndroppedDays: number; upload: { maxBytes: number } } }).drops;
const PIECE_BYTES = (VIDEO as unknown as { posting: { pieces: { pieceBytes: number; retries: number } } }).posting.pieces;
/** How often a call asks whether it records (the same pace as a call's other checks). */
export const RECORD_POLL_MS = 3000;
/** Frames a second of the blurred copy: enough to see movement, small enough to send on any connection. */
const COVER_FPS = 12;
/** How blurred the copy is: nobody can be recognised from it, at any size it is shown. */
const COVER_BLUR_PX = 8;

export type RecordState = { recording: { since: string; stopped: string | null; byYou: boolean } | null; youWant: boolean; otherWants: boolean; now: string };

/** What this phone keeps of one recorded call until it is dropped (or forgotten). */
export type Kept = { key: string; kind: DropKind; ref: string; clear: Blob; cover: Blob; type: string; atMs: number; seconds: number; starter: boolean; keptAt: number };
/** As it lies in the browser's database (kept-file.ts). */
type Stored = Omit<Kept, 'clear' | 'cover'> & { clear: KeptFile | Blob; cover: KeptFile | Blob };

export const keyOf = (kind: DropKind, ref: string) => `${kind}:${ref}`;

/** The first type this browser can record, picture and sound; and one for the silent copy. */
export function recordTypes(can: (t: string) => boolean = browserCan): { clear: string; cover: string } | null {
  // The one order for every recorder (record-types.ts): H.264 where it is named, then WebM, never a plain MP4 first.
  const clear = recordType(can);
  const cover = pictureType(can);
  return clear && cover ? { clear, cover } : null;
}

/** Whether this phone can record for YuhDrop now (browsers with MediaRecorder; the phone apps with their builds). */
export function canRecord(): boolean {
  return typeof MediaRecorder !== 'undefined' && typeof document !== 'undefined' && recordTypes() !== null;
}

/** The blurred copy's size: the camera's shape, never longer than `cover.maxSide`. */
export function coverSize(w: number, h: number, max = RULES.cover.maxSide): { w: number; h: number } {
  if (!w || !h) return { w: Math.round((max * 9) / 16 / 2) * 2, h: max };
  const k = Math.min(1, max / Math.max(w, h));
  // Even numbers: every encoder takes them.
  return { w: Math.max(2, Math.round((w * k) / 2) * 2), h: Math.max(2, Math.round((h * k) / 2) * 2) };
}

/**
 * When this phone's recording started, in milliseconds after the call's recording began (server time), so the drop
 * lines everyone's pictures up. `skew` is the server's clock minus this phone's.
 */
export function offsetMs(o: { since: string; localStart: number; skew: number }): number {
  return Math.max(0, Math.round(o.localStart + o.skew - Date.parse(o.since)));
}

// ---------------------------------------------------------------------------------------------------------------
// What this phone keeps: in memory, and in the browser's own storage so it survives a reload. Never sent anywhere
// before it is dropped; forgotten after keepUndroppedDays.

const memory = new Map<string, Kept>();
const listeners = new Set<() => void>();
const DB_NAME = 'yuh-drops';

function idb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kept', { keyPath: 'key' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
async function inStore<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await idb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const r = run(db.transaction('kept', mode).objectStore('kept'));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function onKeptChange(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
const told = () => listeners.forEach((l) => l());

export async function keep(k: Kept): Promise<void> {
  memory.set(k.key, k);
  told();
  const stored = { ...k, clear: await toKept(k.clear), cover: await toKept(k.cover) };
  await inStore('readwrite', (s) => s.put(stored));
}
export async function forget(key: string): Promise<void> {
  memory.delete(key);
  told();
  await inStore('readwrite', (s) => s.delete(key));
}
/** Everything kept, the old ones (past keepUndroppedDays) forgotten on the way. */
export async function allKept(now = Date.now()): Promise<Kept[]> {
  const stored = (await inStore('readonly', (s) => s.getAll() as IDBRequest<Stored[]>)) ?? [];
  for (const k of stored) if (!memory.has(k.key)) memory.set(k.key, { ...k, clear: fromKept(k.clear), cover: fromKept(k.cover) });
  const out: Kept[] = [];
  for (const k of [...memory.values()]) {
    if (now - k.keptAt > RULES.keepUndroppedDays * 86_400_000) await forget(k.key);
    else out.push(k);
  }
  return out;
}
export async function kept(key: string): Promise<Kept | null> {
  return memory.get(key) ?? (await allKept()).find((k) => k.key === key) ?? null;
}

// ---------------------------------------------------------------------------------------------------------------
// Recording this phone's own person.

type Recorders = { stop: () => Promise<{ clear: Blob; cover: Blob; type: string; seconds: number }>; localStart: number };

/** Starts the two recorders on this phone's own camera and microphone. */
export function startRecorders(stream: MediaStream, now: () => number = Date.now): Recorders | null {
  const types = recordTypes();
  if (!types || typeof document === 'undefined') return null;
  const clearParts: Blob[] = [];
  const coverParts: Blob[] = [];
  const clear = new MediaRecorder(stream, { mimeType: types.clear });
  clear.ondataavailable = (e) => e.data.size && clearParts.push(e.data);

  // The blurred copy: this phone's own picture drawn small and blurred onto a canvas, recorded without sound.
  const track = stream.getVideoTracks()[0];
  const set = track?.getSettings?.() ?? {};
  const size = coverSize(Number(set.width) || 0, Number(set.height) || 0);
  const canvas = document.createElement('canvas');
  canvas.width = size.w;
  canvas.height = size.h;
  const g = canvas.getContext('2d');
  // Your own camera, drawn for the blurred copy: never heard (the listed exception for your own camera preview), so it
  // carries no sound track at all and is marked muted in its markup.
  const shown = document.createElement('video');
  shown.setAttribute('muted', '');
  shown.playsInline = true;
  shown.srcObject = new MediaStream(track ? [track] : []);
  void shown.play().catch(() => undefined);
  const draw = () => {
    if (!g) return;
    g.filter = `blur(${COVER_BLUR_PX}px)`;
    // Drawn a little larger than the canvas so the blur never leaves a sharp or dark edge.
    const pad = COVER_BLUR_PX * 2;
    if (shown.readyState >= 2) g.drawImage(shown, -pad, -pad, size.w + pad * 2, size.h + pad * 2);
    else {
      g.fillStyle = '#1b1d2a';
      g.fillRect(0, 0, size.w, size.h);
    }
  };
  draw();
  const timer = setInterval(draw, Math.round(1000 / COVER_FPS));
  const coverStream = (canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(COVER_FPS);
  const cover = new MediaRecorder(coverStream, { mimeType: types.cover, videoBitsPerSecond: 150_000 });
  cover.ondataavailable = (e) => e.data.size && coverParts.push(e.data);
  const localStart = now();
  clear.start(1000);
  cover.start(1000);
  const ended = (r: MediaRecorder) => new Promise<void>((resolve) => (r.state === 'inactive' ? resolve() : ((r.onstop = () => resolve()), r.stop())));
  return {
    localStart,
    stop: async () => {
      clearInterval(timer);
      await Promise.all([ended(clear), ended(cover)]);
      coverStream.getTracks().forEach((t) => t.stop());
      shown.srcObject = null;
      const type = types.clear.split(';')[0]!;
      return { clear: new Blob(clearParts, { type }), cover: new Blob(coverParts, { type: types.cover.split(';')[0]! }), type, seconds: Math.max(1, Math.round((now() - localStart) / 1000)) };
    },
  };
}

/**
 * Recording in a call that is on: whether it records (everyone in it sees it), the switch (the starter; in a YuhHop
 * Record together), and this phone's own recording, kept here when it stops or the call ends.
 */
export function useDropRecording(o: { api: Api; kind: DropKind; ref: string | null; stream: MediaStream | null; starter: boolean; active: boolean }) {
  const [state, setState] = useState<RecordState | null>(null);
  const [busy, setBusy] = useState(false);
  const recorders = useRef<Recorders | null>(null);
  const meta = useRef<{ since: string; skew: number } | null>(null);
  const opts = useRef(o);
  opts.current = o;

  const apply = useCallback((r: ApiResult<RecordState>) => {
    if (!r.ok) return;
    setState(r.data);
  }, []);

  useEffect(() => {
    if (!o.active || !o.ref) return;
    let live = true;
    const check = async () => {
      const r = await o.api.get<RecordState>(`/v1/drops/recording?kind=${o.kind}&ref=${encodeURIComponent(o.ref!)}`);
      if (live) apply(r);
    };
    void check();
    const t = setInterval(() => void check(), RECORD_POLL_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [o.active, o.ref, o.kind, o.api, apply]);

  const finish = useCallback(async () => {
    const r = recorders.current;
    const m = meta.current;
    recorders.current = null;
    if (!r || !m) return;
    const done = await r.stop();
    const { kind, ref, starter } = opts.current;
    if (!ref || done.clear.size === 0) return;
    await keep({ key: keyOf(kind, ref), kind, ref, clear: done.clear, cover: done.cover, type: done.type, atMs: offsetMs({ since: m.since, localStart: r.localStart, skew: m.skew }), seconds: done.seconds, starter, keptAt: Date.now() });
  }, []);

  // Start this phone's recorders when recording begins; keep what they made when it stops.
  const on = Boolean(state?.recording && !state.recording.stopped);
  useEffect(() => {
    if (on && o.stream && !recorders.current && state?.recording) {
      meta.current = { since: state.recording.since, skew: Date.parse(state.now) - Date.now() };
      recorders.current = startRecorders(o.stream);
    }
    if (!on && recorders.current) void finish();
  }, [on, o.stream, state, finish]);
  // The call ending (this screen closing) stops and keeps it too.
  useEffect(() => () => void finish(), [finish]);

  const toggle = useCallback(
    async (want: boolean) => {
      if (!o.ref) return;
      setBusy(true);
      apply(await o.api.post<RecordState>('/v1/drops/recording', { kind: o.kind, ref: o.ref, on: want }));
      setBusy(false);
    },
    [o.api, o.kind, o.ref, apply],
  );
  return { state, on, stopped: Boolean(state?.recording?.stopped), busy, toggle, can: canRecord() };
}

// ---------------------------------------------------------------------------------------------------------------
// Sending: each file in pieces of the posting size, each piece tried again on its own.

export async function sendDropFile(api: Api, dropId: string, part: 'clear' | 'cover', file: Blob, atMs: number, onProgress?: (done: number, total: number) => void): Promise<ApiResult<{ done: boolean }>> {
  if (file.size > RULES.upload.maxBytes) return { ok: false, status: 413, kind: 'refused', message: 'This recording is too long to drop.' } as ApiResult<{ done: boolean }>;
  const total = Math.max(1, Math.ceil(file.size / PIECE_BYTES.pieceBytes));
  let last: ApiResult<{ done: boolean }> | null = null;
  for (let n = 0; n < total; n++) {
    const piece = file.slice(n * PIECE_BYTES.pieceBytes, Math.min(file.size, (n + 1) * PIECE_BYTES.pieceBytes));
    for (let attempt = 0; attempt <= PIECE_BYTES.retries; attempt++) {
      last = await api.upload<{ done: boolean }>(`/v1/drops/${dropId}/files/${part}?n=${n}&of=${total}&at=${atMs}`, piece, 'application/x-yuhshi-piece');
      if (last.ok || last.kind === 'refused' || last.kind === 'signed-out') break;
    }
    if (!last!.ok) return last!;
    onProgress?.(n + 1, total);
  }
  return last!;
}
