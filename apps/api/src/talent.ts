/** Finding talent on the server (registers/talent.v1.json): a business's projects and the people who answered them. From a quote on it is ordinary YuhWork. */
import type { Db } from '@yuhshi/db';
import { talent as R } from '@yuhshi/registers/talent';
import { notify } from './modules/notifications';
import type { AppContext } from './server';

const DAY = 86_400_000;
export type Project = {
  id: string; org_id: string | null; maker_id: string | null; brand: string; title: string; brief: string; lang: string; category: string; languages: string[]; people: number; budget: number; wanted_days: number | null; open_days: number; state: 'draft' | 'team' | 'declined' | 'open' | 'closed' | 'gone';
  reason: string | null; note: string | null; sent_at: string | Date | null; decided_at: string | Date | null; opened_at: string | Date | null; closes_at: string | Date | null; closed_at: string | Date | null; created_at: string | Date; updated_at: string | Date;
};
export type AnswerState = 'sent' | 'asked' | 'no' | 'closed' | 'withdrawn';
export type TalentAnswer = { id: string; project_id: string; user_id: string; service_id: string; words: string; state: AnswerState; job_id: string | null; is_new: boolean; created_at: string | Date; moved_at: string | Date };

export const projectById = async (db: Db, id: string): Promise<Project | null> => (await db.query<Project>("SELECT * FROM talent_projects WHERE id = $1 AND state <> 'gone'", [id]))[0] ?? null;
export const answerById = async (db: Db, id: string): Promise<TalentAnswer | null> => (await db.query<TalentAnswer>('SELECT * FROM talent_answers WHERE id = $1', [id]))[0] ?? null;

/** The business: its project was checked, someone answered (once until it looks), or its time is over. */
export const tellBusiness = (db: Db, p: Pick<Project, 'id' | 'maker_id'>, now: Date) => (p.maker_id ? notify(db, { userId: p.maker_id, kind: 'project-moved', subject: `${p.id}:${now.getTime()}`, now }) : null);
/** Someone who answered: the business went on with someone else, or the project ended. A request for a quote is YuhWork's own notice. */
const tellPerson = (db: Db, a: Pick<TalentAnswer, 'id' | 'user_id'>, now: Date) => notify(db, { userId: a.user_id, kind: 'project-moved', subject: `${a.id}:${now.getTime()}`, now });

export async function moveAnswer(tx: Db, id: string, to: 'no' | 'closed', now: Date): Promise<boolean> {
  const a = (await tx.query<TalentAnswer>("UPDATE talent_answers SET state = $2, is_new = false, moved_at = $3 WHERE id = $1 AND state = 'sent' RETURNING *", [id, to, now.toISOString()]))[0];
  if (a) await tellPerson(tx, a, now);
  return Boolean(a);
}
/** No new answers, and everyone still waiting hears it. */
export async function closeProject(tx: Db, id: string, now: Date): Promise<boolean> {
  if (!(await tx.query("UPDATE talent_projects SET state = 'closed', closed_at = $2 WHERE id = $1 AND state = 'open' RETURNING id", [id, now.toISOString()])).length) return false;
  for (const a of await tx.query<{ id: string }>("SELECT id FROM talent_answers WHERE project_id = $1 AND state = 'sent'", [id])) await moveAnswer(tx, a.id, 'closed', now);
  return true;
}
/** A business closes: what nobody saw goes, open projects end. */
export async function closeProjects(tx: Db, orgId: string, now: Date): Promise<void> {
  await tx.query("UPDATE talent_projects SET state = 'gone', title = '', brief = '' WHERE org_id = $1 AND state IN ('draft', 'team', 'declined')", [orgId]);
  for (const p of await tx.query<{ id: string }>("SELECT id FROM talent_projects WHERE org_id = $1 AND state = 'open'", [orgId])) await closeProject(tx, p.id, now);
}
/** For Delete account: their answers go; a business's projects go on with its owner. */
export async function leaveTalent(tx: Db, userId: string): Promise<void> {
  await tx.query('DELETE FROM talent_answers WHERE user_id = $1', [userId]);
  await tx.query('UPDATE talent_projects SET maker_id = (SELECT o.owner_id FROM orgs o WHERE o.id = talent_projects.org_id) WHERE maker_id = $1', [userId]);
}

/** Projects whose days are over close; some time after that their answers are deleted. */
export async function sweepTalent(ctx: AppContext): Promise<{ closed: number; removed: number }> {
  const { db } = ctx;
  const now = ctx.now();
  let closed = 0;
  for (const p of await db.query<Project>("SELECT * FROM talent_projects WHERE state = 'open' AND closes_at <= $1 LIMIT 200", [now.toISOString()]))
    await db.transaction(async (tx) => {
      if (!(await closeProject(tx, p.id, now))) return;
      await tellBusiness(tx, p, now);
      closed += 1;
    });
  const removed = (await db.query("DELETE FROM talent_answers WHERE project_id IN (SELECT id FROM talent_projects WHERE state = 'closed' AND closed_at <= $1) RETURNING id", [new Date(now.getTime() - R.keptDays * DAY).toISOString()])).length;
  return { closed, removed };
}
