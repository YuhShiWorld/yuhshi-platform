/**
 * What the app and the video viewer tell each other (owner, 2026-12-03 and 2026-12-08): whether a set plays (End set
 * now sits at the end of the progress line, owner 2026-12-18); other screens can ask the viewer for a set (from Keep Ups, a person's YuhYarns, or a
 * country found in Search or World).
 */
import { useEffect, useState } from 'react';

/** A video as the viewer plays it (Discover's Item); kept loose here so this small file never pulls in the viewer. */
type AnyItem = { id: string } & Record<string, unknown>;
export type WatchRequest = { kind: 'side'; side: 'drops' | 'glints' | 'watch' } | { kind: 'play'; items: AnyItem[]; at: number; side: 'glints' | 'watch' } | { kind: 'keep-up' } | { kind: 'country'; country: string } | { kind: 'mine'; id: string } | { kind: 'yarns'; userId: string } | { kind: 'topic'; topics: string[]; country?: string } | { kind: 'spotlight' } | { kind: 'list'; userId: string; list: string } | { kind: 'video'; id: string } | { kind: 'from'; userId: string; shape: 'vertical' | 'wide' };

type State = { playing: boolean };
let state: State = { playing: false };
let endSet: (() => void) | null = null;
let pending: WatchRequest | null = null;
const listeners = new Set<() => void>();
const requestListeners = new Set<(r: WatchRequest) => void>();

function emit() {
  listeners.forEach((l) => l());
}

/** The viewer says whether a video is on screen, and how to end the set. */
export function setViewer(playing: boolean, onEnd: (() => void) | null): void {
  endSet = onEnd;
  if (state.playing !== playing) {
    state = { playing };
    emit();
  }
}

export function endViewerSet(): void {
  endSet?.();
}

export function useViewerPlaying(): boolean {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return state.playing;
}

/**
 * HOME (owner, 2026-12-19): the viewer is a screen on YuhHome's tab, so a request also asks the app to open it. The
 * app shell listens once; the request is kept until the viewer is open to take it.
 */
let opener: (() => void) | null = null;
export function onWatchOpen(l: (() => void) | null): void {
  opener = l;
}

/** Asks the viewer for a set; it is kept until the viewer is open to take it. */
export function requestWatch(r: WatchRequest): void {
  pending = r;
  opener?.();
  requestListeners.forEach((l) => l(r));
}

export function useWatchRequests(on: (r: WatchRequest) => void): void {
  useEffect(() => {
    if (pending) {
      const r = pending;
      pending = null;
      on(r);
    }
    const l = (r: WatchRequest) => {
      pending = null;
      on(r);
    };
    requestListeners.add(l);
    return () => void requestListeners.delete(l);
  }, [on]);
}

/** Opens ＋ Create on a mode from anywhere (the YuhYarns strip's "Post a YuhYarn" opens the camera on Yarn). */
type CreateMode = 'glints' | 'yarns' | 'yuhshi' | 'live' | 'lessons';
let createListener: ((m: CreateMode) => void) | null = null;
export function onCreateRequest(l: ((m: CreateMode) => void) | null): void {
  createListener = l;
}
/**
 * What ＋ Create starts with when opened from elsewhere: a YuhTopic (YuhMissions' Take Part, MVP2), or the YuhGo list
 * (Call back from a missed call). Read without taking it, so a first render that is thrown away never loses it; the
 * camera lets go of it once it is on screen.
 */
/** `replyTo`: a YuhYarn being answered with a YuhYarn; it shows as a small card in the new one. */
type CreateStart = { topic: string | null; people: 'go' | null; replyTo?: string | null; post?: boolean; /** Ring this person: the question before a YuhGo opens on them. */ call?: string };
let createStart: CreateStart = { topic: null, people: null };
/** `post`: a video is already prepared (`preparePost`, a cut from a YuhDrop): ＋ goes straight on to YuhStudio's screen. */
export function requestCreate(m: CreateMode, topic: string | null = null, people: 'go' | null = null, more: { replyTo?: string; post?: boolean; call?: string } = {}): void {
  createStart = { topic, people, replyTo: more.replyTo ?? null, ...(more.post ? { post: true } : {}), ...(more.call ? { call: more.call } : {}) };
  createListener?.(m);
}
export function peekCreateStart(): CreateStart {
  return createStart;
}
export function releaseCreateStart(s: CreateStart): void {
  if (createStart === s) createStart = { topic: null, people: null };
}

/**
 * What ＋ Create hands to Post a video (owner, 2026-12-09): the clips (joined on YuhShi's server when there are several)
 * or one video, with the caption, YuhTopic and hashtags already written. Posting removes the clips and the draft.
 */
export type PreparedPost = {
  format: 'glints' | 'yarns' | 'sagas';
  parts: Blob[];
  type: string;
  seconds: number;
  caption: string;
  topic: string | null;
  hashtags: Array<{ tag: string; topic: string | null }>;
  clipIds: string[];
  draftId: string | null;
  /** The video carries a track from YuhShi's music library (the post is marked as music). */
  music?: boolean;
  /** A music partner's track in it (registers/music.v1.json), so the post keeps the track's name. */
  musicTrack?: string;
  /** A text YuhYarn (MVP2 decision 5): its words and colour card; there are no parts. */
  card?: { words: string; card: string };
  /** A YuhYarn made in answer to someone's YuhYarn (only where they allow it). */
  replyTo?: string | null;
  /** A YuhGlint or YuhYarn cut from this YuhDrop: it is labelled with where it came from (open build list B8). */
  fromDrop?: string | null;
  /** A YuhDuet (registers/duets.v1.json): the first video and its creator's name, whose yes it waits for. */
  duetOf?: { id: string; name: string } | null;
};
let prepared: PreparedPost | null = null;
export function preparePost(p: PreparedPost): void {
  prepared = p;
}
/**
 * The post being handed over, read without taking it: a first render can be thrown away (a screen still loading
 * suspends it), and taking it there would lose the post. The post screen lets go of it once it is on screen.
 */
export function peekPreparedPost(): PreparedPost | null {
  return prepared;
}
/** The post screen is on screen with it: the next post screen starts empty. */
export function releasePreparedPost(p: PreparedPost | null): void {
  if (p && prepared === p) prepared = null;
}

/** The Data Saver tip shows once each time YuhShi opens, someone signs in or signs up (owner, 2026-12-03). */
let tipDue = true;
export function appOpened(): void {
  tipDue = true;
}
export function takeSaverTip(): boolean {
  const due = tipDue;
  tipDue = false;
  return due;
}
