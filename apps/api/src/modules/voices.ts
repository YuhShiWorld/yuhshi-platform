/**
 * One word, fifty voices (registers/voices.v1.json; Master Blueprint D4): one word in up to fifty languages, played as one
 * film from the videos themselves. A voice is put in only by its maker's tap and is out the moment their video is closed.
 */
import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { topicKey } from '@yuhshi/registers/topics';
import { isVoiceWord, voices as R, wordsShown } from '@yuhshi/registers/voices';
import { requireUser } from '../auth';
import { isAway } from '../kindly';
import { fail, type AppContext } from '../server';
import { item, maySee, people, withCodes } from './posts';

type Post = Parameters<typeof withCodes>[1][number];
type Clip = Post & { word: string; lang: string };
/** A voice counts only while its video is open to everyone. */
const OPEN = "v.status = 'posted' AND v.visibility = 'everyone'";
const clips = (db: Db, word?: string) => db.query<Clip>(`SELECT v.*, c.word, c.lang FROM voice_clips c JOIN video_posts v ON v.id = c.video_id WHERE ${OPEN} AND ($1::text IS NULL OR c.word = $1) ORDER BY c.added_at, c.lang`, [word ?? null]);

export function voicesModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const page = async (me: string) => {
      const all = await clips(ctx.db);
      const mine = (await ctx.db.query<{ languages: string[] | null }>('SELECT languages FROM users WHERE id = $1', [me]))[0]?.languages ?? [];
      const ready = await ctx.db.query<{ id: string; title: string | null; topic: string }>(
        `SELECT id, title, topic FROM video_posts v WHERE owner_id = $1 AND ${OPEN} AND format = 'glints' AND seconds <= $2 AND topic IS NOT NULL AND NOT EXISTS (SELECT 1 FROM voice_clips c WHERE c.video_id = v.id) ORDER BY posted_at DESC LIMIT 100`, [me, R.maxSeconds + 0.5]);
      const count = Object.fromEntries(R.words.map((x) => [x.id, all.filter((c) => c.word === x.id).length]));
      return {
        ok: true,
        films: wordsShown(count).map((x) => {
          const inIt = all.filter((c) => c.word === x.id);
          const taken = new Set(inIt.map((c) => c.lang));
          const free = x.whole ? [] : mine.filter((l) => !taken.has(l));
          return {
            id: x.id, topic: x.topic, whole: x.whole, plays: inIt.length >= R.playsFrom, languages: inIt.map((c) => c.lang),
            mine: inIt.filter((c) => c.owner_id === me).map((c) => ({ videoId: c.id, lang: c.lang })), free,
            ready: free.length ? ready.filter((v) => topicKey(v.topic) === topicKey(x.topic)).slice(0, 5).map((v) => ({ videoId: v.id, title: v.title })) : [],
          };
        }),
      };
    };
    app.get('/v1/voices', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      return me ? reply.send(await page(me)) : reply;
    });
    /** The film for this viewer: every voice whose video they may see, in the order they came. */
    app.get<{ Params: { word: string } }>('/v1/voices/:word', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      if (!isVoiceWord(req.params.word)) return fail(reply, 'notFound', 'There is no such film.');
      const seen = [];
      for (const c of await clips(ctx.db, req.params.word)) if ((await maySee(ctx.db, me, c)) && !(await isAway(ctx.db, me, c.owner_id))) seen.push(c);
      const who = await people(ctx.db, [...new Set(seen.map((c) => c.owner_id))], ctx.now());
      const lang = new Map(seen.map((c) => [c.id, c.lang]));
      return reply.send({ ok: true, items: (await withCodes(ctx.db, seen)).map((v) => ({ ...item(v, who.get(v.owner_id)), voice: lang.get(v.id) })) });
    });
    app.post<{ Params: { word: string }; Body: { videoId?: unknown; lang?: unknown } }>('/v1/voices/:word', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const film = (await page(me)).films.find((x) => x.id === req.params.word);
      const { videoId, lang } = req.body ?? {};
      if (!film || !film.ready.some((v) => v.videoId === videoId)) return fail(reply, 'invalid', 'Choose a short video of yours for this word that everyone can watch.');
      if (typeof lang !== 'string' || !film.free.includes(lang)) return fail(reply, 'invalid', 'Someone has said it in this language already.', { field: 'lang' });
      const put = await ctx.db.transaction(async (tx) => {
        // A closed or deleted video gives its language free.
        await tx.query(`DELETE FROM voice_clips c WHERE c.word = $1 AND c.lang = $2 AND NOT EXISTS (SELECT 1 FROM video_posts v WHERE v.id = c.video_id AND ${OPEN})`, [film.id, lang]);
        return tx.query('INSERT INTO voice_clips (word, lang, video_id, user_id, added_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING word', [film.id, lang, videoId, me, ctx.now().toISOString()]);
      });
      if (!put.length) return fail(reply, 'invalid', 'Someone has said it in this language already.', { field: 'lang' });
      return reply.send(await page(me));
    });
    app.post<{ Params: { videoId: string } }>('/v1/voices/out/:videoId', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      await ctx.db.query('DELETE FROM voice_clips WHERE video_id = $1 AND user_id = $2', [req.params.videoId, me]);
      return reply.send(await page(me));
    });
  };
}
