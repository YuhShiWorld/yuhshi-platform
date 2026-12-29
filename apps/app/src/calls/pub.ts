/**
 * YuhPub, Public Live (registers/pub.v1.json): what the server sends about one YuhPub, and the one way any screen opens
 * it (＋ Create's Go live, Keep ups, a notice). The stage itself is `PubStage`, mounted once in the shell.
 */
import type { WordsCover } from '../components/KindWords';

export type PubPerson = { userId: string; username: string | null; displayName: string | null; country: string | null };
export type PubView = {
  id: string;
  title: string | null;
  /** Only for the host. */
  audience?: 'public' | 'keepups' | 'private';
  host: PubPerson;
  youAreHost: boolean;
  startedAt: string;
  live: boolean;
  /** The host may turn reactions off for everyone. */
  reactions?: boolean;
  /** The address anyone may share, for a Public YuhPub while it is live. */
  link?: string | null;
  ended: { at: string; reason: string | null } | null;
  onScreen: PubPerson[];
  youOnScreen: boolean;
  youInvited: boolean;
  /** Only for the host: people watching now, to bring on screen or take out. */
  watchers: (PubPerson & { invited: boolean })[] | null;
  /** Only for the host: nobody else ever sees a number (rule 31). */
  counts: { watching: number; minutesLeft: number | null; warn: boolean } | null;
};
export type PubLine = { id: string; userId: string; name: string | null; isHost: boolean; words: string; at: string; /** Words that may hurt stand covered (Kind Words). */ kindWords?: WordsCover; /** Your own line's sign: Waiting, Sent or Not sent. */ sign?: 'waiting' | 'sent' | 'failed' };
export type PubLive = { id: string; title: string | null; startedAt: string; keepingUp: boolean; host: PubPerson; picture?: boolean };
export type PubMe = { plan: 'ok' | 'needs-plus'; ageChecked: boolean; minutesLeft: number; /** Shared with a YuhPass Fam, or with the team of a business. */ shared?: boolean; team?: boolean; live: string | null; roomsOpen: boolean };

type Listener = (id: string | null) => void;
let listener: Listener | null = null;
let waiting: string | null = null;
/** Opens a YuhPub over everything; a second one replaces the first. */
export function watchPub(id: string): void {
  if (listener) listener(id);
  else waiting = id;
}
export function onPubRequest(l: Listener): () => void {
  listener = l;
  if (waiting) {
    l(waiting);
    waiting = null;
  }
  return () => {
    if (listener === l) listener = null;
  };
}
