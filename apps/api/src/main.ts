/** Starts the API. DATABASE_URL selects PostgreSQL; without it a temporary in-memory database is used (laptop only). */
import { migrate, pgliteDb, postgresDb } from '@yuhshi/db';
import { TestEmailProvider } from '@yuhshi/providers';
import { buildServer } from './server';

const url = process.env.DATABASE_URL;
if (!url && process.env.NODE_ENV === 'production') throw new Error('DATABASE_URL is required in production');
const db = url ? postgresDb(url) : await pgliteDb();
await migrate(db);
// Real email provider is connected through the provider layer once the sending service exists (W1, L14).
const app = await buildServer({ db, providers: { email: new TestEmailProvider() }, siteOrigin: process.env.SITE_ORIGIN ?? 'https://yuhshi.com', logger: true });
await app.listen({ port: Number(process.env.PORT ?? 8080), host: '0.0.0.0' });
