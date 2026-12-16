/**
 * YuhSafe contract (Master Blueprint Part XVIII): what a phone sends to report, block and appeal.
 * Reasons, queues, outcomes and windows live in registers/safety.v1.json; the server checks every
 * field and decides queues, outcomes and timings. The reported person is named by user id or username.
 */
export interface ReportFiledPayload {
  subjectKind: string;
  /** The thing reported (a message, post, photo ...); for a person, their user id. */
  subjectId?: string;
  userId?: string;
  username?: string;
  reason: string;
  note?: string;
  /** Block them in the same step. */
  alsoBlock?: boolean;
  /**
   * Reported from a piece of content (a video post, a YuhShi exchange): the person must be taking part in it
   * (registers/safety.v1.json fromContent). Anyone else is reported from Report someone in Safety.
   */
  from?: ReportFrom;
}
/** The content a report was made from. */
export interface ReportFrom {
  /** meet: a person shown in YuhMeet (MVP2); its id is that person's user id. */
  kind: 'post' | 'exchange' | 'meet';
  id: string;
}
export interface BlockPayload {
  userId?: string;
  username?: string;
}
export interface AppealFiledPayload {
  decisionId: string;
  note?: string;
}
/** An appeal as the person who made it sees it. */
export interface AppealView {
  status: 'open' | 'decided';
  outcome?: string | undefined;
  words?: string | undefined;
}

/** What a reporter sees about their report. Never who reviewed it. */
export interface MyReport {
  id: string;
  reason: string;
  subjectKind: string;
  status: 'open' | 'decided';
  outcome?: string | undefined;
  words?: string | undefined;
  createdAt: string;
  decidedAt?: string | undefined;
  decisionId?: string | undefined;
  appealUntil?: string | undefined;
  appeal?: AppealView | undefined;
}
/** What a person sees about a decision that affects them. Never who reported. */
export interface DecisionAboutMe {
  id: string;
  outcome: string;
  words: string;
  rule: string;
  decidedAt: string;
  until?: string | undefined;
  appealUntil: string;
  appeal?: AppealView | undefined;
}
