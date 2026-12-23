/**
 * Database changes of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.
 * Ids: 'm1_001_what_it_does', 'm1_002_…', in order. A change here may use tables from ../migrations.ts, never
 * another session's. Never edit one that has been merged: add a new one.
 */
export const m1Migrations: Array<{ id: string; sql: string }> = [
  {
    id: 'm1_001_yuhchat',
    sql: `
      -- YuhChat (registers/chat.v1.json): one chat for two people who keep up with each other. Words never enter the
      -- permanent event log; a removed message keeps no words.
      CREATE TABLE chats (
        id         text        PRIMARY KEY,
        a_id       text        NOT NULL REFERENCES users (id),
        b_id       text        NOT NULL REFERENCES users (id),
        created_at timestamptz NOT NULL,
        last_at    timestamptz NOT NULL,
        CHECK (a_id < b_id),
        UNIQUE (a_id, b_id)
      );
      CREATE INDEX chats_b ON chats (b_id);
      CREATE TABLE chat_messages (
        id              text        PRIMARY KEY,
        chat_id         text        NOT NULL REFERENCES chats (id),
        sender_id       text        NOT NULL REFERENCES users (id),
        words           text        NOT NULL DEFAULT '',
        attachment_kind text,
        attachment_id   text,
        -- A quick reaction to a YuhYarn: a YuhShi sticker or a flag.
        reaction_kind   text        CHECK (reaction_kind IN ('sticker', 'flag')),
        reaction_id     text,
        reply_to        text,
        -- What the message is about (a YuhYarn with its moment, a video, a listing) and the question it answers.
        about_kind      text,
        about_id        text,
        about_at        integer,
        asked           text,
        lang            text,
        at              timestamptz NOT NULL,
        seen_at         timestamptz,
        edited_at       timestamptz,
        edits           integer     NOT NULL DEFAULT 0,
        removed_at      timestamptz,
        hidden_for      text[]      NOT NULL DEFAULT '{}'
      );
      CREATE INDEX chat_messages_chat ON chat_messages (chat_id, at DESC, id DESC);
      CREATE INDEX chat_messages_about ON chat_messages (about_id) WHERE about_id IS NOT NULL;
      -- Earlier words of an edited or removed message: 30 days for safety review of reports, then deleted.
      CREATE TABLE chat_versions (
        message_id text        NOT NULL,
        words      text        NOT NULL,
        saved_at   timestamptz NOT NULL
      );
      CREATE INDEX chat_versions_message ON chat_versions (message_id);
      CREATE TABLE chat_translations (
        message_id text        NOT NULL REFERENCES chat_messages (id) ON DELETE CASCADE,
        lang       text        NOT NULL,
        words      text        NOT NULL,
        source     text        NOT NULL,
        at         timestamptz NOT NULL,
        PRIMARY KEY (message_id, lang)
      );
      -- Every time staff open a reported message (never any other message).
      CREATE TABLE chat_staff_looks (
        message_id text        NOT NULL,
        staff_id   text        NOT NULL,
        at         timestamptz NOT NULL
      );
      -- YuhYarn replies (owner, 2026-12-23): who can reply to each YuhYarn, its Ask sticker, and the answers to it.
      CREATE TABLE yarn_reply_settings (
        video_id text   PRIMARY KEY REFERENCES video_posts (id),
        who      text   NOT NULL CHECK (who IN ('keepups', 'chosen', 'nobody')),
        chosen   text[] NOT NULL DEFAULT '{}'
      );
      CREATE TABLE yarn_asks (
        video_id text        PRIMARY KEY REFERENCES video_posts (id),
        kind     text        NOT NULL CHECK (kind IN ('question', 'poll', 'word')),
        question text        NOT NULL,
        options  jsonb       NOT NULL DEFAULT '[]',
        at       timestamptz NOT NULL
      );
      CREATE TABLE yarn_poll_answers (
        video_id text        NOT NULL REFERENCES video_posts (id),
        user_id  text        NOT NULL REFERENCES users (id),
        choice   text        NOT NULL,
        at       timestamptz NOT NULL,
        PRIMARY KEY (video_id, user_id)
      );
    `,
  },
  {
    // YuhLetter (registers/letter.v1.json): only addresses that asked, sent to only once confirmed, deleted when they leave.
    id: 'm1_002_yuhletter',
    sql: `
      CREATE TABLE letter_subscribers (
        id text PRIMARY KEY,
        email text NOT NULL UNIQUE,
        user_id text REFERENCES users(id),
        topics text[] NOT NULL DEFAULT '{}',
        lang text NOT NULL,
        time_zone text NOT NULL,
        day text NOT NULL,
        hour int NOT NULL,
        -- Null until the person confirms; nothing but the confirming email goes out before that.
        confirmed_at timestamptz,
        confirm_hash text,
        confirm_until timestamptz,
        asked_at timestamptz NOT NULL,
        -- In every email's links: change topics or unsubscribe without signing in.
        manage_key text NOT NULL UNIQUE
      );
      CREATE INDEX letter_subscribers_user ON letter_subscribers (user_id);
      CREATE TABLE letter_issues (
        id text PRIMARY KEY,
        status text NOT NULL CHECK (status IN ('draft', 'review', 'approved')),
        note text NOT NULL DEFAULT '',
        notes jsonb NOT NULL DEFAULT '{}',
        post_ids text[] NOT NULL,
        made_by text NOT NULL,
        submitted_by text,
        approved_by text,
        approved_at timestamptz,
        returned text,
        created_at timestamptz NOT NULL,
        -- Totals only, never who.
        sent int NOT NULL DEFAULT 0,
        opened int NOT NULL DEFAULT 0,
        unsubscribed int NOT NULL DEFAULT 0
      );
      -- Who has had an issue, so nobody gets it twice; removed with the address.
      CREATE TABLE letter_sends (
        issue_id text NOT NULL REFERENCES letter_issues(id),
        subscriber_id text NOT NULL REFERENCES letter_subscribers(id) ON DELETE CASCADE,
        at timestamptz NOT NULL,
        PRIMARY KEY (issue_id, subscriber_id)
      );
    `,
  },
  {
    // Message signs (registers/chat.v1.json signs): Received beside the Read that was already there, and each person's choices.
    id: 'm1_003_message_signs',
    sql: `
      ALTER TABLE chat_messages ADD COLUMN received_at timestamptz;
      -- Read while its reader shared it: switching Read on later never tells about earlier messages.
      ALTER TABLE chat_messages ADD COLUMN read_shared boolean NOT NULL DEFAULT false;
      CREATE TABLE chat_sign_settings (
        user_id text PRIMARY KEY REFERENCES users (id),
        read boolean NOT NULL DEFAULT true,
        doing boolean NOT NULL DEFAULT true
      );
    `,
  },
  {
    // Added by M (M1's note): messages are translated again after a low rating, as YuhComments are.
    id: 'm1_004_chat_retranslation',
    sql: `
      ALTER TABLE chat_translations ADD COLUMN improved_at timestamptz;
      -- When a low rating was last looked at, so words that can't be made better aren't tried again every hour.
      ALTER TABLE chat_translations ADD COLUMN looked_at timestamptz;
    `,
  },
  {
    // YuhSupport and live help (registers/support.v1.json). m1_005 is on the branch m1/account-leave.
    id: 'm1_006_support',
    sql: `
      CREATE TABLE support_cases (
        id text PRIMARY KEY,
        number text NOT NULL UNIQUE,
        user_id text NOT NULL REFERENCES users (id),
        topic text NOT NULL,
        lang text NOT NULL,
        details jsonb NOT NULL,
        urgent boolean NOT NULL,
        state text NOT NULL CHECK (state IN ('open', 'answered', 'closed')),
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        closed_at timestamptz,
        stars int CHECK (stars BETWEEN 1 AND 5),
        mailed_at timestamptz
      );
      CREATE INDEX support_cases_user ON support_cases (user_id, updated_at DESC);
      CREATE INDEX support_cases_state ON support_cases (state, updated_at);
      CREATE TABLE support_messages (
        id text PRIMARY KEY,
        case_id text NOT NULL REFERENCES support_cases (id) ON DELETE CASCADE,
        -- Who at YuhShi wrote it; empty for the person's own words.
        staff_id text REFERENCES users (id),
        words text NOT NULL,
        translated text,
        photo_id text,
        at timestamptz NOT NULL,
        received_at timestamptz,
        read_at timestamptz
      );
      CREATE INDEX support_messages_case ON support_messages (case_id, at);
      CREATE TABLE support_looks (staff_id text NOT NULL REFERENCES users (id), case_id text NOT NULL, what text NOT NULL CHECK (what IN ('case', 'cart')), at timestamptz NOT NULL);
      CREATE INDEX support_looks_case ON support_looks (case_id, at);
    `,
  },
];
