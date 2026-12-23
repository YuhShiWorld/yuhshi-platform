/**
 * Database changes of build session M2 (YuhDrop, calls and the editor). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.
 * Ids: 'm2_001_what_it_does', 'm2_002_…', in order. A change here may use tables from ../migrations.ts, never
 * another session's. Never edit one that has been merged: add a new one.
 */
export const m2Migrations: Array<{ id: string; sql: string }> = [
  {
    // YuhDrop (open build list B8; owner, 2026-12-23: option A). A drop is a whole call; each person in it has a row with
    // their answer and their own files, sent from their own phone: the clear recording (served to no one before they say
    // yes) and the blurred, silent copy their phone made. YuhShi's server only stores them; nothing is encoded here.
    id: 'm2_001_yuhdrop',
    sql: `
      CREATE TABLE drops (
        id            text        PRIMARY KEY,
        code          text        NOT NULL UNIQUE,
        kind          text        NOT NULL CHECK (kind IN ('yuhhop', 'yuhpub', 'yuhgo', 'g-yuhgo')),
        starter_id    text        NOT NULL REFERENCES users (id),
        call_ref      text        NOT NULL,
        title         text,
        audience      text        NOT NULL CHECK (audience IN ('public', 'keep-ups')),
        status        text        NOT NULL CHECK (status IN ('gathering', 'live', 'withdrawn', 'removed')),
        created_at    timestamptz NOT NULL,
        live_at       timestamptz,
        withdrawn_at  timestamptz,
        delete_after  timestamptz,
        UNIQUE (kind, call_ref)
      );
      CREATE INDEX drops_live ON drops (live_at) WHERE status = 'live';
      CREATE INDEX drops_starter ON drops (starter_id, created_at);
      CREATE TABLE drop_people (
        drop_id      text        NOT NULL REFERENCES drops (id),
        user_id      text        NOT NULL REFERENCES users (id),
        country      text,
        answer       text        NOT NULL CHECK (answer IN ('starter', 'asked', 'yes', 'removed')),
        asked_at     timestamptz NOT NULL,
        reminded_at  timestamptz,
        answered_at  timestamptz,
        clear_key    text,
        cover_key    text,
        file_type    text,
        offset_ms    integer     NOT NULL DEFAULT 0,
        seconds      real,
        width        integer,
        height       integer,
        sent_at      timestamptz,
        PRIMARY KEY (drop_id, user_id)
      );
      CREATE INDEX drop_people_user ON drop_people (user_id, answer);
    `,
  },
  {
    // YuhHop opens in your country (open build list B9): who saw "YuhHop opens in your country soon. We'll tell you
    // when." Only the person and their country; told once when it opens there, then the row goes. Removed with the
    // account (ON DELETE CASCADE) and when the person turns the notice off (they are then never told).
    // Numbered after YuhDrop's m2_002 and m2_003 (PR #319, in join-2) once they are in main.
    id: 'm2_002_hop_waitlist',
    sql: `
      CREATE TABLE now_waitlist (
        user_id   text        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        country   text        NOT NULL,
        asked_at  timestamptz NOT NULL
      );
      CREATE INDEX now_waitlist_country ON now_waitlist (country);
    `,
  },
];
