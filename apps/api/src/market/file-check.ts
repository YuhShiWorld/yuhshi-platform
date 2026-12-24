/**
 * The virus check on every file sold or handed over: YuhMarket's files, YuhWork's files and YuhStore's mini apps
 * (registers/market.v1.json files.virusCheck). One line for each stored file, found by where it is kept. A harmful file
 * is never given to anyone, staff included. Without a scanning service connected, a file says it is not checked.
 */
import type { Db } from '@yuhshi/db';
import { vaultName } from '@yuhshi/providers';
import type { AppContext } from '../server';
import { partnersOn } from '../switches';
import { metadefender, ownScanner, type FileScanner } from './file-scan';

export type FileCheck = 'none' | 'checking' | 'clean' | 'harmful' | 'unsure';
export type CheckRow = { storage_key: string; state: 'waiting' | 'clean' | 'harmful' | 'unsure'; ref: string | null; tries: number; next_at: string | Date | null; created_at: string | Date };

/**
 * The service switched on: one passed in (tests), MetaDefender where its key is in the vault, else YuhShi's own ClamAV
 * server once it is set up (`infra/gcloud/deploy.sh` keeps its address and secret in the vault). Null: none yet.
 */
export async function fileScanner(ctx: AppContext): Promise<FileScanner | null> {
  if (ctx.providers.fileScan) return ctx.providers.fileScan;
  const kept = (name: string) => ctx.vault.get(name).catch(() => undefined);
  const key = await kept(vaultName('metadefender', ctx.environment, 'apiKey'));
  if (key && (await partnersOn(ctx.db, ['metadefender'], null)).length) return metadefender({ apiKey: key, fetch: ctx.fetch as never });
  const [url, secret] = [await kept(`scan/${ctx.environment}/url`), await kept(`scan/${ctx.environment}/secret`)];
  return url && secret ? ownScanner({ url, secret, fetch: ctx.fetch as never }) : null;
}

/** What the check says about each of these files. */
export async function checksOf(ctx: AppContext, keys: (string | null | undefined)[]): Promise<(key: string | null | undefined) => FileCheck> {
  const wanted = keys.filter((k): k is string => !!k);
  if (!wanted.length) return () => 'none';
  const rows = new Map((await ctx.db.query<CheckRow>('SELECT * FROM shop_file_checks WHERE storage_key = ANY($1)', [wanted])).map((r) => [r.storage_key, r.state]));
  const waiting: FileCheck = (await fileScanner(ctx)) ? 'checking' : 'none';
  return (key) => {
    const s = key ? rows.get(key) : undefined;
    return !s || s === 'waiting' ? waiting : s;
  };
}

/** Whether any of these was found harmful. */
export async function anyHarmful(db: Db, keys: (string | null | undefined)[]): Promise<boolean> {
  return (await db.query("SELECT 1 FROM shop_file_checks WHERE storage_key = ANY($1) AND state = 'harmful' LIMIT 1", [keys.filter(Boolean)])).length > 0;
}

export const HARMFUL_WORDS = 'The virus check found something harmful in this file, so nobody can open it.';
export const CHECKING_WORDS = 'This file is still being checked for viruses. Try again in a minute.';
/** Why these can't be approved yet; null when they can. */
export async function approvalStop(ctx: AppContext, keys: (string | null | undefined)[]): Promise<string | null> {
  const of = await checksOf(ctx, keys);
  const all = keys.filter(Boolean).map(of);
  if (all.includes('harmful')) return 'The virus check found something harmful in a file. Decline it, and say which file.';
  return all.includes('checking') ? 'A file is still being checked for viruses. Try again in a minute.' : null;
}
