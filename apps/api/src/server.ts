import { loadLanguages } from '@yuhshi/i18n';
import hosting from '../../../registers/hosting.v1.json';
import { guardMaintenance, mayRun } from './modules/maintenance';
import { safePageFetch, type PageFetch } from './safe-fetch';
import { linkPreviewsModule } from './modules/link-previews';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { API_VERSION, apiError, errorCodes, type ApiError, type ErrorCode } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, type Fetch, type FileStore, type Providers, type SecretVault } from '@yuhshi/providers';
import { identityModule } from './modules/identity';
import { platformModule } from './modules/platform';
import { safetyModule } from './modules/safety';
import { syncModule } from './modules/sync';
import { usernamesModule } from './modules/usernames';
import { ageModule } from './modules/age';
import { givingModule } from './modules/giving';
import { giftsModule } from './modules/gifts';
import { countryPack } from '@yuhshi/registers';
import { photosModule } from './modules/photos';
import { picturesModule } from './modules/pictures';
import { namesModule } from './modules/names';
import { connectionsModule } from './modules/connections';
import { meetModule } from './modules/meet';
import { passkeysModule } from './modules/passkeys';
import { securityModule } from './modules/security';
import { twoStepModule } from './modules/two-step';
import { recoveryModule } from './modules/recovery';
import { TextUnavailable } from './modules/security';
import { outsideModule } from './modules/outside';
import { expireMedia, mediaModule } from './modules/media';
import { rescanPhotos } from './modules/photos';
import { caseTimers, casesModule } from './modules/cases';
import { exchangesModule, expireExchanges, pairExchanges } from './modules/exchanges';
import { checkVideos } from './modules/videos';
import { checkVideoPosts, postsModule, sweepYarns } from './modules/posts';
import { gifRoutes } from './modules/gifs';
import { listsModule } from './modules/lists';
import { commentUploadsModule } from './modules/comment-uploads';
import { editsModule, sweepVersions } from './modules/edits';
import { notificationsModule, sweepNotifications } from './modules/notifications';
import { linksModule } from './modules/links';
import { nowModule, sweepNowEvidence } from './modules/now';
import { roomsModule } from './modules/rooms';
import { eventsModule, sweepEventReminders } from './modules/events';
import { spacesModule } from './modules/spaces';
import { kinModule } from './modules/kin';
import { blogModule } from './modules/blog';
import { rightsModule } from './modules/rights';
import { prepareStreams } from './video-stream';
import { checkPubReplays, pubModule, sweepPubs } from './modules/pub';
import { feedbackModule } from './modules/feedback';
import { ratingModule } from './modules/rating';
import { meetingModule } from './modules/meeting';
import { passportModule } from './modules/passport';
import { pointsModule, sweepPlanPoints } from './modules/points';
import { spacesLiveModule, sweepQuietRooms } from './modules/spaces-live';
import { engagementSweep } from './modules/engagement';
import { retranslateSweep } from './modules/rating';
import { lanes } from './lanes/index';

/** Scheduled work the API runs (hourly in production; tests call it directly). */
export interface YuhshiJobs {
  expireMedia(): Promise<{ removed: number; bytes: number }>;
  /** Pictures still Checking because the scan service did not answer are scanned again (every minute). */
  rescanPhotos(): Promise<{ scanned: number; waiting: number }>;
  /** Counter-notice waits, withheld photos and case keeping periods (hourly). */
  caseTimers(): Promise<{ restored: number; deleted: number }>;
  /** Pairs people who both asked for a YuhShi, oldest first (every minute). */
  pairExchanges(): Promise<{ paired: number }>;
  /** Ends requests and exchanges past their time and removes turn words after 90 days (hourly). */
  expireExchanges(): Promise<{ ended: number; wordsRemoved: number }>;
  /** Video turns still Checking: frames sampled and scanned (every few seconds). */
  checkVideos(): Promise<{ checked: number; waiting: number }>;
  checkVideoPosts(): Promise<{ checked: number; waiting: number }>;
  /** Earlier versions of words past 30 days are deleted (daily; edits register). */
  sweepVersions(): Promise<{ removed: number }>;
  sweepNotifications(): Promise<{ removed: number }>;
  /** YuhHop evidence past its keeping time is deleted unless a case holds it (daily). */
  sweepNowEvidence(): Promise<{ removed: number }>;
  /** YuhYarns past 24 hours deleted for people with the archive switched off (hourly). */
  sweepYarns(): Promise<{ removed: number }>;
  /** Public engagement levels (words and minerals) worked out for every posted video (hourly). */
  engagementSweep(): Promise<{ videos: number }>;
  retranslateSweep(): Promise<{ checked: number; improved: number }>;
  /** YuhEvents reminders a day and 10 minutes before (every few minutes). */
  sweepEventReminders(): Promise<{ sent: number }>;
  sweepPubs(): Promise<{ ended: number }>;
  checkPubReplays(): Promise<{ checked: number; expired: number }>;
  prepareStreams(): Promise<{ prepared: string | null }>;
  sweepQuietRooms(): Promise<number>;
  sweepPlanPoints(): Promise<{ given: number }>;
}

declare module 'fastify' {
  interface FastifyInstance {
    jobs: YuhshiJobs;
    /** Whether timed work may run now: most of it waits while YuhShi is closed for maintenance. */
    mayRun: (job: string) => Promise<boolean>;
    laneJobs: Array<{ name: string; every: number; run: () => Promise<unknown> }>;
  }
}
import type { HttpFetch } from './oidc';
import { realWebAuthn, type WebAuthn } from './webauthn';

export interface AppOptions {
  db: Db;
  providers: Providers;
  /** HTTP/2 without TLS, behind a host that ends TLS itself. */
  h2c?: boolean;
  /** Where people open links from emails, e.g. https://yuhshi.com */
  siteOrigin: string;
  now?: () => Date;
  logger?: boolean;
  /** Where partner keys are kept (Google Secret Manager in production). */
  vault?: SecretVault;
  /** Owner accounts that can open the private side before any staff exist. */
  ownerUserIds?: string[];
  /** For "Test connection" calls to partners. */
  fetch?: Fetch;
  /** Passkeys; production uses @simplewebauthn/server for yuhshi.com. */
  webauthn?: WebAuthn;
  /** Which partner keys this server uses from the vault: test (sandbox) or live. */
  environment?: 'test' | 'live';
  /** Full HTTP for sign-in partners (Google, Microsoft, Apple); tests pass a fake. */
  httpFetch?: HttpFetch;
  /** Media file storage (Cloudflare R2 in production). */
  files?: FileStore;
  /** Reads pasted links' pages for their previews, never inside a private network (tests pass a fake). */
  pageFetch?: PageFetch;
  /**
   * Whether Giving is switched on in a country (buy, receive or convert). Always the lawyer-confirmed switches in
   * registers/countries.v1.json; tests pass their own so the rules behind the switch can be checked.
   */
  givingOpen?: (country: string | null, kind: 'buy' | 'receive' | 'convert') => boolean;
}

export interface AppContext extends Required<Omit<AppOptions, 'logger' | 'h2c'>> {}

/** Sends a plain-words error (contracts api.ts) with the right status code. */
export function fail(reply: FastifyReply, code: ErrorCode, message: string, extra: { field?: string; retryAfter?: number } = {}) {
  const body: ApiError = apiError(code, message, extra);
  return reply.status(errorCodes[code].status).send(body);
}

/**
 * The YuhShi API: one modular monolith (Technical Architecture). Each module registers its
 * own routes; modules talk through the event log, never through each other's tables.
 */
export async function buildServer(opts: AppOptions): Promise<FastifyInstance> {
  // YuhShi writes to people in every language it has.
  await loadLanguages();
  // Logs keep only the path: sign-in codes, states and tokens in query strings never reach a log (L21, G5).
  const app = Fastify({
    // The same routes and answers over HTTP/2 without TLS; Fastify types that server apart.
    ...(opts.h2c ? ({ http2: true } as object) : {}),
    logger: opts.logger ? { serializers: { req: (r: { method: string; url: string }) => ({ method: r.method, path: r.url.split('?')[0]!.replace(/(\/public\/receipts\/).+/, '$1…') }) } } : false,
    bodyLimit: 256 * 1024,
  });
  const ctx: AppContext = {
    db: opts.db,
    providers: opts.providers,
    siteOrigin: opts.siteOrigin,
    now: opts.now ?? (() => new Date()),
    vault: opts.vault ?? new MemoryVault(),
    ownerUserIds: opts.ownerUserIds ?? [],
    fetch: opts.fetch ?? ((url, init) => fetch(url, init)),
    environment: opts.environment ?? 'test',
    httpFetch: opts.httpFetch ?? ((url, init) => fetch(url, init)),
    files: opts.files ?? new MemoryFileStore(),
    pageFetch: opts.pageFetch ?? safePageFetch,
    givingOpen: opts.givingOpen ?? ((country, kind) => (country ? countryPack(country).giving?.[kind] === true : false)),
    webauthn:
      opts.webauthn ??
      (() => {
        const host = new URL(opts.siteOrigin).hostname;
        return realWebAuthn({ rpId: host, rpName: 'YuhShi', origins: [opts.siteOrigin, `https://app.${host}`] });
      })(),
  };

  // api.yuhshi.com is for other companies' servers: only what the hosting register opens there, never a person's own addresses.
  const { host: apiHost, opens } = hosting.services.find((x) => x.id === 'api') as { host: string; opens: string[] };
  app.addHook('onRequest', async (req, reply) => {
    const host = (req.headers.host ?? String(req.headers[':authority'] ?? '')).split(':')[0]!.toLowerCase();
    if (host !== apiHost && !(host.startsWith('api.') && host.endsWith(`.${apiHost.slice(4)}`))) return;
    const path = req.url.split('?')[0]!;
    if (!opens.some((o) => (o.endsWith('/') ? path.startsWith(o) : path === o))) return fail(reply, 'notFound', 'There is nothing here.');
  });
  guardMaintenance(ctx, app);
  app.addHook('onSend', async (_req, reply) => {
    reply.header('Yuhshi-Api-Version', API_VERSION);
    reply.header('Cache-Control', 'no-store');
  });

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, _req, reply) => {
    if (err.validation || err.statusCode === 400) return fail(reply, 'invalid', 'Something in the request is not right. Check it and try again.');
    if (err.statusCode === 413) return fail(reply, 'invalid', 'That is too large to send in one go.');
    if (err.name === 'TextUnavailable' || err instanceof TextUnavailable) {
      app.log.warn({ cause: String((err as TextUnavailable).cause) }, 'text message not sent');
      return fail(reply, 'unavailable', "We couldn't send a text message to that number right now. Use your email instead, or try again later.");
    }
    app.log.error(err);
    return fail(reply, 'internal', 'Something went wrong on our side. Please try again.');
  });
  app.setNotFoundHandler((_req, reply) => fail(reply, 'notFound', 'There is nothing here.'));

  await app.register(platformModule(ctx));
  await app.register(identityModule(ctx));
  await app.register(passkeysModule(ctx));
  await app.register(securityModule(ctx));
  await app.register(twoStepModule(ctx));
  await app.register(recoveryModule(ctx));
  await app.register(outsideModule(ctx));
  await app.register(mediaModule(ctx));
  await app.register(usernamesModule(ctx));
  await app.register(ageModule(ctx));
  await app.register(namesModule(ctx));
  await app.register(syncModule(ctx));
  await app.register(connectionsModule(ctx));
  await app.register(safetyModule(ctx));
  await app.register(givingModule(ctx));
  await app.register(giftsModule(ctx));
  await app.register(photosModule(ctx));
  await app.register(picturesModule(ctx));
  await app.register(casesModule(ctx));
  await app.register(exchangesModule(ctx));
  await app.register(meetModule(ctx));
  await app.register(postsModule(ctx));
  await app.register(gifRoutes(ctx));
  await app.register(listsModule(ctx));
  await app.register(commentUploadsModule(ctx));
  await app.register(editsModule(ctx));
  await app.register(notificationsModule(ctx));
  await app.register(linksModule(ctx));
  await app.register(linkPreviewsModule(ctx));
  await app.register(nowModule(ctx));
  await app.register(roomsModule(ctx));
  await app.register(eventsModule(ctx));
  await app.register(spacesModule(ctx));
  await app.register(spacesLiveModule(ctx));
  await app.register(kinModule(ctx));
  await app.register(blogModule(ctx));
  await app.register(rightsModule(ctx));
  await app.register(pubModule(ctx));
  await app.register(feedbackModule(ctx));
  await app.register(ratingModule(ctx));
  await app.register(pointsModule(ctx));
  await app.register(meetingModule(ctx));
  await app.register(passportModule(ctx));
  // The build sessions' own modules (src/lanes).
  for (const lane of lanes) for (const make of lane.modules) await app.register(make(ctx));
  app.decorate('jobs', { prepareStreams: () => prepareStreams(ctx), expireMedia: () => expireMedia(ctx), rescanPhotos: () => rescanPhotos(ctx), caseTimers: () => caseTimers(ctx), pairExchanges: () => pairExchanges(ctx), expireExchanges: () => expireExchanges(ctx), checkVideos: () => checkVideos(ctx), checkVideoPosts: () => checkVideoPosts(ctx), sweepVersions: () => sweepVersions(ctx), sweepNotifications: () => sweepNotifications(ctx), sweepNowEvidence: () => sweepNowEvidence(ctx), sweepYarns: () => sweepYarns(ctx), engagementSweep: () => engagementSweep(ctx), retranslateSweep: () => retranslateSweep(ctx), sweepEventReminders: () => sweepEventReminders(ctx), sweepPubs: () => sweepPubs(ctx), checkPubReplays: () => checkPubReplays(ctx), sweepQuietRooms: () => sweepQuietRooms(ctx), sweepPlanPoints: () => sweepPlanPoints(ctx) } satisfies YuhshiJobs);
  app.decorate('mayRun', (job: string) => mayRun(ctx, job));
  app.decorate('laneJobs', lanes.flatMap((lane) => lane.jobs.map((j) => ({ name: j.name, every: j.every, run: () => j.run(ctx) }))));
  return app;
}
