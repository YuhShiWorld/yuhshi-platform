/** Starts the API. DATABASE_URL selects PostgreSQL; without it a temporary in-memory database is used (laptop only). */
import { migrate, pgliteDb, postgresDb } from '@yuhshi/db';
import { googleTranslator, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestIdentityCheckProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { partnerIdentityCheck, partnerTextMessages } from './partners';
import { scanAwaiting, YuhshiImageScanner } from '@yuhshi/scan';
import { dbFingerprintStore } from './fingerprint-store';
import { buildServer } from './server';
import { ffmpegBuild } from './video';

const url = process.env.DATABASE_URL;
const production = process.env.NODE_ENV === 'production';
if (!url && production) throw new Error('DATABASE_URL is required in production');
// Partner keys live in Google Secret Manager (connections register); the owner adds them on the
// private Connections page. Real partners (email sending, age checks, payments, text messages) are connected through the
// provider layer when their contracts are signed; test providers never serve real people.
if (production) throw new Error('Real providers are not connected yet: production start is blocked until they are (L4).');
// FFmpeg reads and samples video turns on the server only, and only a build without GPL or non-free parts (G10).
const ff = await ffmpegBuild();
if (production && !ff.allowed) throw new Error(ff.available ? `This FFmpeg build is not allowed (G10): built with ${ff.refused.join(', ')}. Use an LGPL build.` : 'FFmpeg is required for video turns (L27).');
const db = url ? postgresDb(url) : await pgliteDb();
await migrate(db);
// YuhShi's own image scan service (L26): every picture is checked on YuhShi's servers, never by an outside service.
const imageScan = new YuhshiImageScanner(dbFingerprintStore(db));
const awaiting = scanAwaiting(imageScan);
if (production && awaiting.length) throw new Error(`The image scan service does not yet cover: ${awaiting.join(', ')} (registers/image-scan.v1.json, awaiting).`);
const siteOrigin = process.env.SITE_ORIGIN ?? 'https://yuhshi.com';
const environment: 'test' | 'live' = process.env.YUHSHI_PARTNER_ENV === 'live' ? 'live' : 'test';
// One vault for the keys pasted on the Connections page and for the partners that use them (Google Secret Manager
// replaces the memory vault with the Google Cloud set-up, L5).
const vault = new MemoryVault();
// Text messages and the ID check go through the partners switched on per country when YUHSHI_PARTNERS=on (L21);
// otherwise, on a laptop, through the test partners.
const partners = process.env.YUHSHI_PARTNERS === 'on' ? { db, vault, environment, fetch: (u: string, i?: RequestInit) => fetch(u, i), siteOrigin } : null;
const app = await buildServer({
  db,
  vault,
  providers: {
    email: new TestEmailProvider(),
    ageCheck: new TestAgeCheckProvider(),
    payments: new TestPaymentsProvider(),
    textMessages: partners ? partnerTextMessages(partners) : new TestTextMessageProvider(),
    identityCheck: partners ? partnerIdentityCheck(partners) : new TestIdentityCheckProvider(),
    imageScan,
    // "See in English" on YuhComments: Google Cloud Translation on Cloud Run (GOOGLE_CLOUD_PROJECT is set there);
    // without it the button is not offered.
    ...(process.env.GOOGLE_CLOUD_PROJECT ? { translate: googleTranslator({ projectId: process.env.GOOGLE_CLOUD_PROJECT, fetch: (u, i) => fetch(u, i) }) } : {}),
  },
  siteOrigin,
  environment,
  ownerUserIds: (process.env.YUHSHI_OWNER_USER_IDS ?? '').split(',').filter(Boolean),
  logger: true,
});
// The 90-day media rule (G9) runs every hour; it is safe to run twice.
setInterval(() => void app.jobs.expireMedia().catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// Copyright waits, withheld photos and case keeping periods, hourly.
setInterval(() => void app.jobs.caseTimers().catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// Yuhshis: pair people who both asked every minute; end what ran out of time and remove old turn words hourly.
setInterval(() => void app.jobs.pairExchanges().catch((err) => app.log.error(err)), 60 * 1000).unref();
setInterval(() => void app.jobs.expireExchanges().catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// Pictures left Checking while the scan service was busy or down are scanned again every minute.
setInterval(() => void app.jobs.rescanPhotos().catch((err) => app.log.error(err)), 60 * 1000).unref();
// Video turns wait Checking until their frames are scanned; checked every 5 seconds.
setInterval(() => void app.jobs.checkVideos().catch((err) => app.log.error(err)), 5 * 1000).unref();
setInterval(() => void app.jobs.checkVideoPosts().catch((err) => app.log.error(err)), 5 * 1000).unref();
// Earlier versions of edited words are deleted after 30 days (editing and change rules, owner 2026-12-09).
setInterval(() => void app.jobs.sweepVersions().catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
setInterval(() => void app.jobs.sweepNotifications().catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
setInterval(() => void app.jobs.sweepYarns().catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// Public engagement levels: words and minerals worked out every hour (owner, 2026-12-11).
setInterval(() => void app.jobs.engagementSweep().catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// RATING: translations rated low by 5 or more people are translated again, checked, and their raters told.
setInterval(() => void app.jobs.retranslateSweep().catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// YuhEvents reminders a day and 10 minutes before: checked every 2 minutes.
setInterval(() => void app.jobs.sweepEventReminders().catch((err) => app.log.error(err)), 2 * 60 * 1000).unref();
// YuhPub: ends a YuhPub whose host's phone went away, every minute.
setInterval(() => void app.jobs.sweepPubs().catch((err) => app.log.error(err)), 60 * 1000).unref();
// YuhSpace rooms nobody has been in for a few minutes close (an app closed without Leave).
setInterval(() => void app.jobs.sweepQuietRooms().catch((err) => app.log.error(err)), 60 * 1000).unref();
// YuhPass monthly bonus points (and YuhPass Life's welcome) once each calendar month, checked every hour.
setInterval(() => void app.jobs.sweepPlanPoints().catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
setInterval(() => void app.jobs.sweepNowEvidence().catch((err) => app.log.error(err)), 24 * 60 * 60 * 1000).unref();
await app.listen({ port: Number(process.env.PORT ?? 8080), host: '0.0.0.0' });
