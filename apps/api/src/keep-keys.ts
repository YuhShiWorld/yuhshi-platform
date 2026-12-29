/**
 * Puts keys into the sealed vault from the server itself (infra/anywhere): a JSON object of names and values on standard
 * input, never on the command line, where other programs could read it. An empty value leaves what is there. Says only
 * how many it kept.
 */
import { text } from 'node:stream/consumers';
import { migrate, postgresDb } from '@yuhshi/db';
import { sealedVault } from './sealed-vault';

const { DATABASE_URL: url, YUHSHI_VAULT_KEY: key } = process.env;
if (!url || !key) throw new Error('DATABASE_URL and YUHSHI_VAULT_KEY are needed');
const given = Object.entries(JSON.parse(await text(process.stdin)) as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== '');
const db = postgresDb(url);
await migrate(db);
const vault = sealedVault(db, key);
for (const [name, value] of given) await vault.put(name, value);
console.log(`Kept ${given.length}.`);
await db.close();
