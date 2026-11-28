import { appendEvent, type EventEnvelope, type EventType } from '@yuhshi/contracts';
import type { Db } from './db';

type Row = {
  stream: string;
  seq: string | number;
  id: string;
  type: string;
  version: number;
  occurred_at: string | Date;
  actor_kind: string;
  actor_id: string;
  subject: string;
  op_id: string | null;
  payload: unknown;
  prev_hash: string;
  hash: string;
};

function iso(v: string | Date): string {
  return (v instanceof Date ? v : new Date(v)).toISOString();
}

function toEnvelope(r: Row): EventEnvelope {
  const e: EventEnvelope = {
    id: r.id,
    type: r.type as EventType,
    version: r.version,
    seq: Number(r.seq),
    occurredAt: iso(r.occurred_at),
    actor: { kind: r.actor_kind as EventEnvelope['actor']['kind'], id: r.actor_id },
    subject: r.subject,
    payload: r.payload,
    prevHash: r.prev_hash.trim(),
    hash: r.hash.trim(),
  };
  if (r.op_id) e.opId = r.op_id;
  return e;
}

export type NewEvent<P = unknown> = Omit<EventEnvelope<P>, 'seq' | 'prevHash' | 'hash' | 'version'> & { version?: number };

/**
 * Appends an event to the end of its stream, sealing it into the hash chain.
 * Must run inside a transaction; the stream is locked so two writers never fork it.
 */
export async function appendToStream<P>(tx: Db, stream: string, event: NewEvent<P>): Promise<EventEnvelope<P>> {
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [stream]);
  const last = await tx.query<Row>('SELECT * FROM events WHERE stream = $1 ORDER BY seq DESC LIMIT 1', [stream]);
  const sealed = appendEvent<P>(last[0] ? toEnvelope(last[0]) : undefined, event);
  await tx.query(
    `INSERT INTO events (stream, seq, id, type, version, occurred_at, actor_kind, actor_id, subject, op_id, payload, prev_hash, hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      stream,
      sealed.seq,
      sealed.id,
      sealed.type,
      sealed.version,
      sealed.occurredAt,
      sealed.actor.kind,
      sealed.actor.id,
      sealed.subject,
      sealed.opId ?? null,
      JSON.stringify(sealed.payload),
      sealed.prevHash,
      sealed.hash,
    ],
  );
  return sealed;
}

/** All events of a stream, oldest first. */
export async function readStream(db: Db, stream: string): Promise<EventEnvelope[]> {
  return (await db.query<Row>('SELECT * FROM events WHERE stream = $1 ORDER BY seq', [stream])).map(toEnvelope);
}
