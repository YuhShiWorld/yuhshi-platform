/** Database changes of NOTICE (claude/patches/build-brief-2026-12-25-notice.md). */
export const noticeMigrations: Array<{ id: string; sql: string }> = [
  {
    id: 'notice_001_controller',
    sql: `
      -- When a notice really became an alert, for the one daily limit.
      ALTER TABLE notifications ADD COLUMN alerted_at timestamptz;
      CREATE INDEX notifications_alerted ON notifications (user_id, alerted_at) WHERE alerted_at IS NOT NULL;
      -- What rings on this device, by group: a word, never a sound.
      ALTER TABLE push_devices ADD COLUMN tones jsonb NOT NULL DEFAULT '{}';
      -- A YuhGo or G-YuhGo that rang on someone's devices, until it stopped. Gone after a day.
      CREATE TABLE call_rings (
        call_id    text        NOT NULL,
        user_id    text        NOT NULL REFERENCES users (id),
        at         timestamptz NOT NULL,
        sent       boolean     NOT NULL DEFAULT false,
        stopped_at timestamptz,
        PRIMARY KEY (call_id, user_id)
      );
      CREATE INDEX call_rings_on ON call_rings (at) WHERE stopped_at IS NULL;
    `,
  },
  {
    id: 'notice_002_coming',
    sql: `
      -- The coming dates this phone keeps and rings by itself: kind, thing and minute.
      ALTER TABLE push_devices ADD COLUMN keeps jsonb NOT NULL DEFAULT '[]';
    `,
  },
  {
    id: 'notice_003_everywhere',
    sql: `
      -- Whether the phones were told that a notice was opened somewhere, so its alert goes from their screens.
      ALTER TABLE notifications ADD COLUMN closed boolean NOT NULL DEFAULT false;
      CREATE INDEX notifications_to_close ON notifications (read_at) WHERE alerted_at IS NOT NULL AND NOT closed;
    `,
  },
  {
    id: 'notice_004_undo',
    sql: `
      -- What the last button on this notice did, so Undo can put it back for a few seconds.
      ALTER TABLE notifications ADD COLUMN undo jsonb;
    `,
  },
  {
    id: 'notice_005_health',
    sql: `
      -- When this device's own alert service last took an alert from YuhShi, for "Do alerts reach this device?".
      ALTER TABLE push_devices ADD COLUMN reached_at timestamptz;
    `,
  },
  {
    id: 'notice_006_incoming',
    sql: `
      -- Why someone calls: one of the register's words, never free text, gone when the call ends.
      ALTER TABLE now_calls ADD COLUMN about text;
      ALTER TABLE go_rooms ADD COLUMN about text;
      -- Declined: it stops for the person rung, and rings on for the caller to its usual end.
      ALTER TABLE now_calls ADD COLUMN declined_at timestamptz;
      -- Moving a call to another device: which sign-in holds it, until when it is offered, and which connection is meant.
      ALTER TABLE now_calls ADD COLUMN a_session text;
      ALTER TABLE now_calls ADD COLUMN b_session text;
      ALTER TABLE now_calls ADD COLUMN a_move_until timestamptz;
      ALTER TABLE now_calls ADD COLUMN b_move_until timestamptz;
      ALTER TABLE now_calls ADD COLUMN line integer NOT NULL DEFAULT 0;
      ALTER TABLE now_signals ADD COLUMN line integer NOT NULL DEFAULT 0;
      -- "I'll call you back": told once at that time, then gone after a day.
      CREATE TABLE call_backs (
        call_id text        PRIMARY KEY,
        user_id text        NOT NULL REFERENCES users (id),
        with_id text        NOT NULL REFERENCES users (id),
        at      timestamptz NOT NULL,
        told_at timestamptz
      );
      CREATE INDEX call_backs_due ON call_backs (at) WHERE told_at IS NULL;
    `,
  },
  {
    id: 'notice_007_kindly',
    sql: `
      -- People someone doesn't want to be reminded of. Only they see it; the other one is never told.
      CREATE TABLE kind_pauses (
        user_id text NOT NULL REFERENCES users (id),
        person_id text NOT NULL REFERENCES users (id),
        at timestamptz NOT NULL,
        PRIMARY KEY (user_id, person_id)
      );
      -- Discreet mode: alerts on this device never say that they are YuhShi's.
      ALTER TABLE push_devices ADD COLUMN discreet boolean NOT NULL DEFAULT false;
    `,
  },
  {
    id: 'notice_008_storm',
    sql: `
      -- When "A lot is new" last went out, so it isn't said twice.
      ALTER TABLE users ADD COLUMN push_storm_at timestamptz;
    `,
  },
  {
    id: 'notice_009_cause',
    sql: `
      -- One cause, one line: the line a notice stands under while a part of YuhShi isn't working.
      ALTER TABLE notifications ADD COLUMN under text;
      CREATE INDEX notifications_under ON notifications (under) WHERE under IS NOT NULL;
      -- One open line for each part, however many things fail at the same moment.
      CREATE UNIQUE INDEX notifications_trouble ON notifications (user_id, (link->>'part')) WHERE kind = 'service-trouble' AND link->>'back' IS NULL;
    `,
  },
  {
    id: 'notice_010_move_group',
    sql: `
      -- A G-YuhGo on the device that holds it, and until when it may go on on another one. For every call that moves:
      -- whether the camera and the microphone were on, so nobody is seen or heard who had chosen not to be.
      ALTER TABLE go_room_people ADD COLUMN session text;
      ALTER TABLE go_room_people ADD COLUMN move_until timestamptz;
      ALTER TABLE go_room_people ADD COLUMN move_as text;
      ALTER TABLE now_calls ADD COLUMN a_move_as text;
      ALTER TABLE now_calls ADD COLUMN b_move_as text;
    `,
  },
  {
    id: 'notice_011_answers',
    sql: `
      -- A ready answer waits here while it can be undone; then it becomes an ordinary message.
      CREATE TABLE ready_answers (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users (id),
        other_id text NOT NULL REFERENCES users (id),
        notification_id text NOT NULL,
        ready text NOT NULL,
        lang text NOT NULL,
        reads text[] NOT NULL DEFAULT '{}',
        goes_at timestamptz NOT NULL,
        UNIQUE (user_id, other_id)
      );
      CREATE INDEX ready_answers_go ON ready_answers (goes_at);
      -- Which ready answer a message is, so each person reads it in their own language.
      ALTER TABLE chat_messages ADD COLUMN ready text;
      -- Remind me on Wi-Fi: it comes back when that device says so, or at remind_at.
      ALTER TABLE notifications ADD COLUMN remind_wifi boolean NOT NULL DEFAULT false;
    `,
  },
  {
    id: 'notice_012_alarms',
    sql: `
      -- Don't let me miss this: one thing the person chose, that rings like an alarm until it is stopped.
      CREATE TABLE alarms (
        user_id    text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        kind       text        NOT NULL,
        subject    text        NOT NULL,
        minutes    integer     NOT NULL,
        -- When it starts, as last seen: only for finding those that are near.
        starts_at  timestamptz NOT NULL,
        -- For which start it was stopped, or put off and until when: a moved start rings again.
        stopped_for timestamptz,
        later_for  timestamptz,
        later_to   timestamptz,
        told_at    timestamptz,
        PRIMARY KEY (user_id, kind, subject)
      );
      CREATE INDEX alarms_near ON alarms (starts_at);
    `,
  },
  {
    id: 'notice_013_locked_calls',
    sql: `
      -- A call on a locked phone. The iPhone has an address of its own for calls; and each ring has a ticket (kept as a
      -- fingerprint) with which a phone that isn't opened can ask whether it still rings, and decline it. Nothing else.
      ALTER TABLE push_devices ADD COLUMN call_address text;
      ALTER TABLE call_rings ADD COLUMN ticket text;
      CREATE UNIQUE INDEX call_rings_ticket ON call_rings (ticket) WHERE ticket IS NOT NULL;
    `,
  },
];
