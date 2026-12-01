/** Starts the API. DATABASE_URL selects PostgreSQL; without it a temporary in-memory database is used (laptop only). */
import { migrate, pgliteDb, postgresDb } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from './server';

const url = process.env.DATABASE_URL;
const production = process.env.NODE_ENV === 'production';
if (!url && production) throw new Error('DATABASE_URL is required in production');
// Partner keys live in Google Secret Manager (connections register); the owner adds them on the
// private Connections page. Real partners (email sending, age checks, payments, text messages) are connected through the
// provider layer when their contracts are signed; test providers never serve real people.
if (production) throw new Error('Real providers are not connected yet: production start is blocked until they are (L4).');
const db = url ? postgresDb(url) : await pgliteDb();
await migrate(db);
const app = await buildServer({
  db,
  providers: { email: new TestEmailProvider(), ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() },
  siteOrigin: process.env.SITE_ORIGIN ?? 'https://yuhshi.com',
  environment: process.env.YUHSHI_PARTNER_ENV === 'live' ? 'live' : 'test',
  ownerUserIds: (process.env.YUHSHI_OWNER_USER_IDS ?? '').split(',').filter(Boolean),
  logger: true,
});
// The 90-day media rule (G9) runs every hour; it is safe to run twice.
setInterval(() => void app.jobs.expireMedia().catch((err) => app.log.error(err)), 60 * 60 * 1000).unref();
await app.listen({ port: Number(process.env.PORT ?? 8080), host: '0.0.0.0' });
