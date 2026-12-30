/** Starts the API. DATABASE_URL selects PostgreSQL; without it a temporary in-memory database is used (laptop only). */
import { connectedTranslator } from './google';
import { migrate, pgliteDb, postgresDb } from '@yuhshi/db';
import { CloudStorageFileStore, MemoryVault, SecretManagerVault, TestAgeCheckProvider, TestEmailProvider, TestIdentityCheckProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { partnerPayments } from './pay-partners';
import { partnerIdentityCheck, partnerTextMessages } from './partners';
import { scanAwaiting, YuhshiImageScanner } from '@yuhshi/scan';
import { dbFingerprintStore } from './fingerprint-store';
import { buildServer } from './server';
import { S3FileStore } from './s3-files';
import { sealedVault } from './sealed-vault';
import { video } from '@yuhshi/registers/video';
import { ffmpegBuild } from './video';
import { ConnectedEmail, smtpFromSettings } from './smtp';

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
// Hosting is the owner's choice (registers/hosting.v1.json providers; owner, 2026-12-18: "I can also use a different
// service for this and not only google cloud"). One vault for the keys pasted on the Connections page, the room
// server's and relay's keys, and the partners that use them:
//   YUHSHI_VAULT=google  Google Secret Manager (GOOGLE_CLOUD_PROJECT; set by infra/anywhere/update.sh)
//   YUHSHI_VAULT=sealed  any provider: sealed in the database under YUHSHI_VAULT_KEY (32 bytes, base64)
//   unset                memory, on a laptop only
const project = process.env.GOOGLE_CLOUD_PROJECT;
const vaultKind = process.env.YUHSHI_VAULT;
if (vaultKind === 'google' && !project) throw new Error('YUHSHI_VAULT=google needs GOOGLE_CLOUD_PROJECT');
if (vaultKind === 'sealed' && !process.env.YUHSHI_VAULT_KEY) throw new Error('YUHSHI_VAULT=sealed needs YUHSHI_VAULT_KEY');
if (!vaultKind && production) throw new Error('Choose a vault for production: YUHSHI_VAULT=google or sealed');
// Media (pictures, sounds, evidence frames): Cloud Storage with YUHSHI_FILES_BUCKET, or any S3-compatible service
// (Amazon S3, Cloudflare R2, Backblaze B2, Wasabi, DigitalOcean Spaces, MinIO) with the S3_* settings.
const bucket = process.env.YUHSHI_FILES_BUCKET;
const s3 = process.env.S3_BUCKET && process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT, region: process.env.S3_REGION ?? 'auto', bucket: process.env.S3_BUCKET, accessKeyId: process.env.S3_ACCESS_KEY_ID ?? '', secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '' } : null;
if (s3 && (!s3.accessKeyId || !s3.secretAccessKey)) throw new Error('S3 storage needs S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY');
const files = bucket ? new CloudStorageFileStore({ bucket, fetch: (u, i) => fetch(u, i) }) : s3 ? new S3FileStore({ ...s3, fetch: (u, i) => fetch(u, i) }) : undefined;
if (!files && production) throw new Error('Choose media storage for production: YUHSHI_FILES_BUCKET or the S3_* settings');
const vault = vaultKind === 'google' ? new SecretManagerVault({ projectId: project!, fetch: (u, i) => fetch(u, i) }) : vaultKind === 'sealed' ? sealedVault(db, process.env.YUHSHI_VAULT_KEY!) : new MemoryVault();
// Text messages and the ID check go through the partners switched on per country when YUHSHI_PARTNERS=on (L21);
// otherwise, on a laptop, through the test partners.
const partners = process.env.YUHSHI_PARTNERS === 'on' ? { db, vault, environment, fetch: (u: string, i?: RequestInit) => fetch(u, i), siteOrigin } : null;
const translation = connectedTranslator({ db, vault, environment, fetch: (u, i) => fetch(u, i) });
await translation.look().catch(() => undefined);
const app = await buildServer({
  db,
  vault,
  ...(files ? { files } : {}),
  providers: {
    // Real email once an email company is connected in the Console, or with SMTP_HOST, SMTP_USER and SMTP_PASSWORD; never in code.
    email: new ConnectedEmail(vault, environment, smtpFromSettings(process.env) ?? new TestEmailProvider()),
    ageCheck: new TestAgeCheckProvider(),
    // The partners' own payments once they are switched on; the test payments until then (M5, pay-partners).
    payments: partners ? partnerPayments(partners) : new TestPaymentsProvider(),
    textMessages: partners ? partnerTextMessages(partners) : new TestTextMessageProvider(),
    identityCheck: partners ? partnerIdentityCheck(partners) : new TestIdentityCheckProvider(),
    imageScan,
    // "See in English" and every other translation: Google, once its key is in the Console; without it nothing offers it.
    get translate() {
      return translation.engine;
    },
  },
  siteOrigin,
  environment,
  ownerUserIds: (process.env.YUHSHI_OWNER_USER_IDS ?? '').split(',').filter(Boolean),
  logger: true,
  // HTTP/2 from a host that ends TLS itself (Cloud Run, set by deploy.sh): without it one upload may hold at most 32 MiB there.
  h2c: process.env.YUHSHI_H2C === '1',
});
// Timed work waits while YuhShi is closed for maintenance; safety and checking go on (registers/maintenance.v1.json).
const quiet = async (name: string, run: () => Promise<unknown>) => void ((await app.mayRun(name)) && (await run()));
// The 90-day media rule (G9) runs every hour; it is safe to run twice.
setInterval(() => void quiet('expireMedia', app.jobs.expireMedia).catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// Copyright waits, withheld photos and case keeping periods, hourly.
setInterval(() => void quiet('caseTimers', app.jobs.caseTimers).catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// Yuhshis: pair people who both asked every minute; end what ran out of time and remove old turn words hourly.
setInterval(() => void quiet('pairExchanges', app.jobs.pairExchanges).catch((err) => app.log.error(err)), 60 * 1000).unref();
setInterval(() => void quiet('expireExchanges', app.jobs.expireExchanges).catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// Pictures left Checking while the scan service was busy or down are scanned again every minute.
setInterval(() => void quiet('rescanPhotos', app.jobs.rescanPhotos).catch((err) => app.log.error(err)), 60 * 1000).unref();
// Video turns wait Checking until their frames are scanned; checked every 5 seconds.
setInterval(() => void quiet('checkVideos', app.jobs.checkVideos).catch((err) => app.log.error(err)), 5 * 1000).unref();
setInterval(() => void quiet('checkVideoPosts', app.jobs.checkVideoPosts).catch((err) => app.log.error(err)), 5 * 1000).unref();
// Earlier versions of edited words are deleted after 30 days (editing and change rules, owner 2026-12-09).
setInterval(() => void quiet('sweepVersions', app.jobs.sweepVersions).catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
setInterval(() => void quiet('sweepNotifications', app.jobs.sweepNotifications).catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
setInterval(() => void quiet('sweepYarns', app.jobs.sweepYarns).catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// Public engagement levels: words and minerals worked out every hour (owner, 2026-12-11).
setInterval(() => void quiet('engagementSweep', app.jobs.engagementSweep).catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// RATING: translations rated low by 5 or more people are translated again, checked, and their raters told.
setInterval(() => void quiet('retranslateSweep', app.jobs.retranslateSweep).catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
// YuhEvents reminders a day and 10 minutes before: checked every 2 minutes.
setInterval(() => void quiet('sweepEventReminders', app.jobs.sweepEventReminders).catch((err) => app.log.error(err)), 2 * 60 * 1000).unref();
// YuhPub: ends a YuhPub whose host's phone went away, every minute.
setInterval(() => void quiet('sweepPubs', app.jobs.sweepPubs).catch((err) => app.log.error(err)), 60 * 1000).unref();
// YuhPub replays: finished recordings checked (image scan, copyright check) and old ones deleted, every minute.
setInterval(() => void quiet('checkPubReplays', app.jobs.checkPubReplays).catch((err) => app.log.error(err)), 60 * 1000).unref();
// Videos that follow the connection: the next one's sizes, one at a time.
setInterval(() => void quiet('prepareStreams', app.jobs.prepareStreams).catch((err) => app.log.error(err)), video.stream.everyMs).unref();
// YuhSpace rooms nobody has been in for a few minutes close (an app closed without Leave).
setInterval(() => void quiet('sweepQuietRooms', app.jobs.sweepQuietRooms).catch((err) => app.log.error(err)), 60 * 1000).unref();
// YuhPass monthly bonus points (and YuhPass Life's welcome) once each calendar month, checked every hour.
setInterval(() => void quiet('sweepPlanPoints', app.jobs.sweepPlanPoints).catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
setInterval(() => void quiet('sweepNowEvidence', app.jobs.sweepNowEvidence).catch((err) => app.log.error(err)), 24 * 60 * 60 * 1000).unref();
// Google's key and its switch, looked at even while YuhShi is closed: it changes nothing of anyone's.
setInterval(() => void translation.look().catch((err) => app.log.error(err)), 60 * 1000).unref();
// The build sessions' own timed work (src/lanes).
for (const j of app.laneJobs) setInterval(() => void quiet(j.name, j.run).catch((err) => app.log.error(err)), j.every).unref();
await app.listen({ port: Number(process.env.PORT ?? 8080), host: '0.0.0.0' });
