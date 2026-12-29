/**
 * Download my data (registers/leave.v1.json download): everything YuhShi keeps about a person, table by table, in one
 * readable page and one file other services can read, with their photos and sounds; each video is its own file. Never
 * passwords, codes or keys, never who reported them, and other people only by username.
 */
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { words } from '@yuhshi/i18n';
import { leave as L } from '@yuhshi/registers/leave';
import { crc32 } from 'node:zlib';
import { sizeOf } from '../large-files';
import { sizeKey, widths } from '../modules/photos';
import { post } from '../post/send';
import type { AppContext } from '../server';
import { NEVER_GIVEN, plans } from './tables';

export type Part = { name: string; key: string; bytes: number; type: string; kind: 'data' | 'video' };
type Entry = { name: string; bytes: Uint8Array };

/** A plain zip with nothing pressed smaller: photos and sounds already are. Names are UTF-8. */
export function zip(entries: Entry[], at: Date): Buffer {
  const time = (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1);
  const date = ((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate();
  const body: Buffer[] = [];
  const list: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const crc = crc32(e.bytes);
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x0800, 2); h.writeUInt16LE(0, 4); h.writeUInt16LE(time, 6); h.writeUInt16LE(date, 8);
    h.writeUInt32LE(crc, 10); h.writeUInt32LE(e.bytes.length, 14); h.writeUInt32LE(e.bytes.length, 18); h.writeUInt16LE(name.length, 22);
    body.push(Buffer.from('PK\x03\x04', 'latin1'), h, name, Buffer.from(e.bytes));
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    list.push(Buffer.from('PK\x01\x02', 'latin1'), Buffer.from([20, 0]), h, tail, name);
    offset += 30 + name.length + e.bytes.length;
  }
  const dir = Buffer.concat(list);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(entries.length, 4); end.writeUInt16LE(entries.length, 6); end.writeUInt32LE(dir.length, 8); end.writeUInt32LE(offset, 12);
  return Buffer.concat([...body, dir, Buffer.from('PK\x05\x06', 'latin1'), end]);
}

const html = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const plain = (name: string) => name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/**
 * A gift has two sides, and each sees only its own: the giver never learns what the receiver got, nor the receiver what
 * was paid. Of a gift given together, nobody can work out who gave how much (registers/gift-circles.v1.json).
 */
function hideOtherSide(kept: Record<string, unknown>, row: Record<string, unknown>, me: string): void {
  const hidden = row.giver_id === me ? ['received', 'arrives', 'cash_minor', 'cash_status', 'ready_at', 'released_at', 'payout_id'] : ['from_spending', 'from_cashable', 'value_minor', 'lot_id', 'paid_with', ...(row.circle_id ? ['received', 'cash_minor', 'arrives'] : [])];
  for (const c of hidden) delete kept[c];
}

/** Everything about one person, by table. Other people's ids become their username, or "Deleted account". */
export async function gather(db: Db, me: string): Promise<Record<string, Array<Record<string, unknown>>>> {
  const out: Record<string, Array<Record<string, unknown>>> = {};
  const ids = new Set<string>();
  for (const [t, p] of Object.entries(plans)) {
    if (p.what === 'none' || p.notGiven || !p.who) continue;
    // Reports about someone are never given to them: they would show who made them. Their own reports are.
    const who = t === 'reports' ? ['reporter_id'] : t === 'cases' ? ['filed_by'] : t === 'blocks' ? ['blocker_id'] : t === 'keep_up' || t === 'keep_up_settings' || t === 'keep_in_touch' || t === 'notifications' || t === 'recovery_friends' || t === 'yarn_pauses' || t === 'kind_pauses' ? ['user_id'] : t === 'keep_asks' ? ['asker_id'] : t === 'first_messages' ? ['from_id'] : p.who;
    const rows = await db.query<Record<string, unknown>>(`SELECT * FROM ${t} WHERE ${who.map((c) => `${c} = $1`).join(' OR ')}`, [me]);
    const kept = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([c, v]) => v !== null && !NEVER_GIVEN.test(c) && !(p.others ?? []).includes(c) && !(p.files ?? []).includes(c))));
    if (t === 'gifts_given') for (const [i, r] of rows.entries()) hideOtherSide(kept[i]!, r, me);
    if (!kept.length) continue;
    out[t] = kept;
    for (const id of JSON.stringify(kept).match(/usr_[0-9A-Z]{26}/g) ?? []) ids.add(id);
  }
  // A YuhChat reads as both sides, as it does in the app; what was removed stays removed.
  const chats = (out.chats ?? []).map((c) => c.id);
  if (chats.length) out.chat_messages = (await db.query<Record<string, unknown>>("SELECT chat_id, sender_id, words, attachment_kind, at, edited_at FROM chat_messages WHERE chat_id = ANY($1) AND removed_at IS NULL AND NOT ($2 = ANY(hidden_for)) ORDER BY chat_id, at", [chats, me])).map((r) => (ids.add(r.sender_id as string), r));
  // Both sides of a conversation with YuhShi; who at YuhShi answered is not theirs to have.
  if (out.support_cases?.length) out.support_messages = await db.query<Record<string, unknown>>("SELECT case_id, CASE WHEN staff_id IS NULL THEN 'you' ELSE 'YuhShi' END AS written_by, words, translated, at FROM support_messages WHERE case_id = ANY($1) ORDER BY case_id, at", [out.support_cases.map((c) => c.id)]);
  // Staff's notes on their cases are about them too, so they are given (registers/support.v1.json desk.notes).
  if (out.support_cases?.length) {
    const notes = await db.query<Record<string, unknown>>("SELECT case_id, 'YuhShi' AS written_by, words, at FROM support_notes WHERE case_id = ANY($1) ORDER BY case_id, at", [out.support_cases.map((c) => c.id)]);
    if (notes.length) out.support_notes = notes;
    const changes = await db.query<Record<string, unknown>>('SELECT case_id, kind, name, to_name, team, at FROM support_events WHERE case_id = ANY($1) ORDER BY case_id, at', [out.support_cases.map((c) => c.id)]);
    if (changes.length) out.support_changes = changes;
  }
  const names = new Map((await db.query<{ owner_id: string; name: string }>("SELECT owner_id, name FROM usernames WHERE status = 'current' AND owner_id = ANY($1)", [[...ids]])).map((r) => [r.owner_id, `@${r.name}`]));
  // Wherever an id stands, also inside a list or a note of what happened, people are named as they are in YuhShi.
  return JSON.parse(JSON.stringify(out).replace(/usr_[0-9A-Z]{26}/g, (id) => (id === me ? 'you' : (names.get(id) ?? 'Deleted account')))) as typeof out;
}

function page(all: Record<string, Array<Record<string, unknown>>>, title: string, lang: string, dir: string, at: Date): string {
  const cell = (v: unknown) => html(v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const parts = Object.entries(all).map(([t, rows]) => {
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    return `<details><summary>${html(plain(t))} (${rows.length})</summary><div><table><tr>${cols.map((c) => `<th>${html(plain(c))}</th>`).join('')}</tr>${rows.map((r) => `<tr>${cols.map((c) => `<td dir="auto">${r[c] === undefined ? '' : cell(r[c])}</td>`).join('')}</tr>`).join('')}</table></div></details>`;
  });
  return `<!doctype html><html lang="${lang}" dir="${dir}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${html(title)}</title><style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:70rem;margin:auto;padding:1rem}summary{font-weight:600;padding:.6rem 0;cursor:pointer}div{overflow-x:auto}td,th{border:1px solid;padding:.3rem .5rem;text-align:start;vertical-align:top}table{border-collapse:collapse}</style><h1>${html(title)}</h1><p>${at.toISOString().slice(0, 10)}</p>${parts.join('')}</html>`;
}

/** Makes one waiting download: its zip files and the list of videos. */
export async function makeDownload(ctx: AppContext, d: { id: string; user_id: string; lang: string }): Promise<void> {
  const { db, files } = ctx;
  const now = ctx.now();
  const w = words(d.lang);
  const all = await gather(db, d.user_id);
  const parts: Part[] = [];
  const limit = L.download.partMegabytes * 1024 * 1024;
  let batch: Entry[] = [
    { name: 'your-data.html', bytes: Buffer.from(page(all, w.t('leave.download.file'), w.lang, w.dir, now)) },
    { name: 'your-data.json', bytes: Buffer.from(JSON.stringify({ made: now.toISOString(), ...all }, null, 1)) },
  ];
  let size = 0;
  const flush = async () => {
    if (!batch.length) return;
    const bytes = zip(batch, now);
    const key = `account-downloads/${d.id}/${parts.length + 1}.zip`;
    await files.put(key, bytes, 'application/zip');
    parts.push({ name: `YuhShi-${parts.length + 1}.zip`, key, bytes: bytes.length, type: 'application/zip', kind: 'data' });
    batch = [];
    size = 0;
  };
  const add = async (name: string, key: string) => {
    const f = await files.get(key).catch(() => null);
    if (!f) return;
    if (size && size + f.bytes.length > limit) await flush();
    batch.push({ name, bytes: f.bytes });
    size += f.bytes.length;
  };
  for (const p of await db.query<{ id: string; kind: string; file_key: string; sizes: string | null }>("SELECT id, kind, file_key, sizes FROM profile_photos WHERE user_id = $1 AND status = 'shown' AND file_key IS NOT NULL", [d.user_id])) {
    const widest = widths(p).sort((a, b) => b - a)[0];
    await add(`photos/${p.kind}-${p.id}.webp`, widest ? sizeKey(p.file_key, widest) : p.file_key);
  }
  for (const m of await db.query<{ id: string; kind: string; storage_key: string; content_type: string | null }>("SELECT id, kind, storage_key, content_type FROM media_items WHERE owner_id = $1 AND status = 'shown' AND deleted_at IS NULL", [d.user_id])) await add(`${m.kind}/${m.id}.${(m.content_type ?? '').split('/')[1]?.split(';')[0] || 'bin'}`, m.storage_key);
  await flush();
  for (const v of await db.query<{ id: string; title: string | null; copies: Record<string, { key?: string }> }>("SELECT id, title, copies FROM video_posts WHERE owner_id = $1 AND status NOT IN ('deleted', 'escalated', 'removed') ORDER BY created_at", [d.user_id])) {
    const key = v.copies?.main?.key;
    const bytes = key ? await sizeOf(files, key).catch(() => null) : null;
    if (key && bytes) parts.push({ name: `${(v.title ?? '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || v.id}.${key.endsWith('.webm') ? 'webm' : 'mp4'}`, key, bytes, type: key.endsWith('.webm') ? 'video/webm' : 'video/mp4', kind: 'video' });
  }
  await db.query("UPDATE account_downloads SET status = 'ready', ready_at = $2, until = $3, parts = $4 WHERE id = $1", [d.id, now.toISOString(), new Date(now.getTime() + L.download.keptDays * 86_400_000).toISOString(), JSON.stringify(parts)]);
  await post(ctx, { kind: 'data-ready', key: d.id, userId: d.user_id, lang: w.lang, said: { vars: { days: `n:${L.download.keptDays}` } } }).catch(() => undefined);
}

/** Every minute: downloads people asked for are made, one at a time; ready ones go after their days. */
export async function sweepDownloads(ctx: AppContext): Promise<{ made: number; removed: number }> {
  const now = ctx.now();
  let made = 0;
  // Taken by one server; one that stopped half way is taken again after an hour.
  const next = (await ctx.db.query<{ id: string; user_id: string; lang: string }>("UPDATE account_downloads SET status = 'making', taken_at = $1 WHERE id = (SELECT id FROM account_downloads WHERE status = 'waiting' OR (status = 'making' AND taken_at < $2) ORDER BY asked_at LIMIT 1) RETURNING id, user_id, lang", [now.toISOString(), new Date(now.getTime() - 3_600_000).toISOString()]))[0];
  if (next) {
    await makeDownload(ctx, next);
    made = 1;
  }
  const old = await ctx.db.query<{ id: string; parts: Part[] }>("SELECT id, parts FROM account_downloads WHERE status = 'ready' AND until < $1 LIMIT 50", [now.toISOString()]);
  for (const o of old) {
    // Only the files made for it: the videos in the list are the person's own and stay.
    for (const p of o.parts) if (p.kind === 'data') await ctx.files.remove(p.key);
    await ctx.db.query('DELETE FROM account_downloads WHERE id = $1', [o.id]);
  }
  return { made, removed: old.length };
}
export const newDownloadId = (now: Date) => newId('accountDownload', now.getTime());
