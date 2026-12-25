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
    // Recording a call for YuhDrop (open build list B8, B9). The person who started the call turns recording on and
    // off (in a YuhHop both must tap Record together, and either can stop); while it is on, each phone records only its
    // own person. A drop can be made only from a call that was recorded. Nothing of the call itself is kept here.
    id: 'm2_002_drop_recording',
    sql: `
      CREATE TABLE drop_recordings (
        kind        text        NOT NULL CHECK (kind IN ('yuhhop', 'yuhpub', 'yuhgo', 'g-yuhgo')),
        call_ref    text        NOT NULL,
        started_at  timestamptz NOT NULL,
        started_by  text        NOT NULL REFERENCES users (id),
        stopped_at  timestamptz,
        PRIMARY KEY (kind, call_ref)
      );
      CREATE TABLE drop_record_wants (
        kind        text        NOT NULL,
        call_ref    text        NOT NULL,
        user_id     text        NOT NULL REFERENCES users (id),
        at          timestamptz NOT NULL,
        PRIMARY KEY (kind, call_ref, user_id)
      );
    `,
  },
  {
    // YuhGlints and YuhYarns cut from a drop (open build list B8): which drop each came from and who is shown clearly in
    // it, so Remove Me also takes down every cut that shows that person clearly.
    id: 'm2_003_drop_cuts',
    sql: `
      CREATE TABLE drop_cuts (
        video_id    text        PRIMARY KEY,
        drop_id     text        NOT NULL REFERENCES drops (id),
        people      text[]      NOT NULL,
        created_at  timestamptz NOT NULL
      );
      CREATE INDEX drop_cuts_drop ON drop_cuts (drop_id);
    `,
  },
  {
    // YuhHop opens in your country (open build list B9): who saw "YuhHop opens in your country soon. We'll tell you
    // when." Only the person and their country; told once when it opens there, then the row goes. Removed with the
    // account (ON DELETE CASCADE) and when the person turns the notice off (they are then never told).
    id: 'm2_004_hop_waitlist',
    sql: `
      CREATE TABLE now_waitlist (
        user_id   text        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        country   text        NOT NULL,
        asked_at  timestamptz NOT NULL
      );
      CREATE INDEX now_waitlist_country ON now_waitlist (country);
    `,
  },
  {
    // Message signs in YuhTurns (registers/chat.v1.json signs): when one of the other person's devices first had the
    // turn (Received). Read is the turn's own opened_at. Nothing else about either person is kept; the row goes with its
    // YuhShi as before.
    id: 'm2_005_turn_received',
    sql: `ALTER TABLE exchange_turns ADD COLUMN received_at timestamptz;`,
  },
  {
    // YuhPub hours a YuhPass Fam shares, and bought YuhAddon YuhPub Hours that carry into the next month: how many of
    // each person's bought minutes have been used beyond the included minutes, so what is left of them never runs out at the
    // month's end. Counted against whoever bought them. Removed with the account (ON DELETE CASCADE).
    id: 'm2_006_pub_hours_spent',
    sql: `
      CREATE TABLE pub_hour_spent (
        user_id  text    PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        minutes  numeric NOT NULL DEFAULT 0
      );
    `,
  },
  {
    // Share Out, direct posting (owner, 2026-12-24): the member's connected accounts on other platforms (tokens
    // sealed, never shown or sent to the app), the few minutes' state of a sign-in that is under way, and each post
    // sent to a platform with its state and the address it got there. All go with the account.
    id: 'm2_007_share_direct',
    sql: `
      CREATE TABLE share_links (
        user_id     text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        account     text        NOT NULL,
        external_id text        NOT NULL,
        handle      text,
        sealed      text        NOT NULL,
        state       text        NOT NULL,
        expires_at  timestamptz,
        created_at  timestamptz NOT NULL,
        updated_at  timestamptz NOT NULL,
        PRIMARY KEY (user_id, account)
      );
      CREATE TABLE share_asks (
        state      text        PRIMARY KEY,
        user_id    text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        account    text        NOT NULL,
        verifier   text        NOT NULL,
        created_at timestamptz NOT NULL
      );
      CREATE TABLE share_posts (
        id          text        PRIMARY KEY,
        user_id     text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        video_id    text        NOT NULL,
        destination text        NOT NULL,
        account     text        NOT NULL,
        place       text        NOT NULL,
        part        integer     NOT NULL,
        parts       integer     NOT NULL,
        caption     text        NOT NULL DEFAULT '',
        title       text        NOT NULL DEFAULT '',
        options     jsonb       NOT NULL DEFAULT '{}',
        file_key    text,
        state       text        NOT NULL,
        remote      text,
        remote_id   text,
        link        text,
        problem     text,
        tries       integer     NOT NULL DEFAULT 0,
        next_at     timestamptz NOT NULL,
        created_at  timestamptz NOT NULL,
        done_at     timestamptz
      );
      CREATE INDEX share_posts_due ON share_posts (next_at) WHERE done_at IS NULL;
      CREATE INDEX share_posts_video ON share_posts (user_id, video_id);
    `,
  },
  {
    // Continue with YuhShi (registers/continue.v1.json): companies' apps, their keys, the people who continued with
    // them, one-time asks and codes, tokens, YuhShi's signing keys, and forwarding addresses on relay.yuhshi.com.
    id: 'm2_008_continue',
    sql: `
      CREATE TABLE continue_clients (
        id            text        PRIMARY KEY,
        owner_id      text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        name          text        NOT NULL,
        site          text        NOT NULL,
        privacy_url   text,
        returns       text[]      NOT NULL DEFAULT '{}',
        domains       text[]      NOT NULL DEFAULT '{}',
        logout_url    text,
        public        boolean     NOT NULL DEFAULT false,
        secret_hash   text,
        scopes        text[]      NOT NULL DEFAULT '{openid}',
        testers       text[]      NOT NULL DEFAULT '{}',
        state         text        NOT NULL DEFAULT 'testing',
        sent_at       timestamptz,
        checked_by    text,
        checked_at    timestamptz,
        approved_by   text,
        approved_at   timestamptz,
        decline_reason text,
        off_at        timestamptz,
        off_reason    text,
        pending       jsonb,
        sector_key    text        NOT NULL,
        created_at    timestamptz NOT NULL,
        updated_at    timestamptz NOT NULL
      );
      CREATE INDEX continue_clients_owner ON continue_clients (owner_id);
      CREATE INDEX continue_clients_waiting ON continue_clients (state, sent_at);
      CREATE TABLE continue_grants (
        user_id     text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        client_id   text        NOT NULL REFERENCES continue_clients (id) ON DELETE CASCADE,
        sub         text        NOT NULL,
        scopes      text[]      NOT NULL,
        email_way   text        NOT NULL DEFAULT 'relay',
        created_at  timestamptz NOT NULL,
        used_at     timestamptz NOT NULL,
        ended_at    timestamptz,
        PRIMARY KEY (user_id, client_id)
      );
      CREATE UNIQUE INDEX continue_grants_sub ON continue_grants (client_id, sub);
      CREATE TABLE continue_asks (
        id          text        PRIMARY KEY,
        client_id   text        NOT NULL REFERENCES continue_clients (id) ON DELETE CASCADE,
        return_to   text        NOT NULL,
        scopes      text[]      NOT NULL,
        state       text,
        nonce       text,
        challenge   text,
        device_hash text        UNIQUE,
        user_code   text        UNIQUE,
        user_id     text        REFERENCES users (id) ON DELETE CASCADE,
        answer      text,
        created_at  timestamptz NOT NULL
      );
      CREATE TABLE continue_keys (
        hash        text        PRIMARY KEY,
        kind        text        NOT NULL,
        client_id   text        NOT NULL REFERENCES continue_clients (id) ON DELETE CASCADE,
        user_id     text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        family      text        NOT NULL,
        scopes      text[]      NOT NULL,
        challenge   text,
        return_to   text,
        nonce       text,
        ends_at     timestamptz,
        used_at     timestamptz,
        created_at  timestamptz NOT NULL
      );
      CREATE INDEX continue_keys_person ON continue_keys (client_id, user_id);
      CREATE TABLE continue_signing (
        kid         text        PRIMARY KEY,
        public_jwk  jsonb       NOT NULL,
        sealed      text        NOT NULL,
        created_at  timestamptz NOT NULL,
        retired_at  timestamptz
      );
      CREATE TABLE continue_relay (
        address     text        PRIMARY KEY,
        reply       text        NOT NULL UNIQUE,
        user_id     text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        client_id   text        NOT NULL REFERENCES continue_clients (id) ON DELETE CASCADE,
        on_at       timestamptz,
        created_at  timestamptz NOT NULL,
        UNIQUE (user_id, client_id)
      );
      CREATE TABLE continue_logouts (
        id          text        PRIMARY KEY,
        client_id   text        NOT NULL REFERENCES continue_clients (id) ON DELETE CASCADE,
        sub         text        NOT NULL,
        tries       integer     NOT NULL DEFAULT 0,
        next_at     timestamptz NOT NULL,
        created_at  timestamptz NOT NULL
      );
      -- A company is told whenever someone stops continuing with it, also when the account is deleted (the rows go
      -- with the account, and this writes the notice first).
      CREATE FUNCTION continue_tell() RETURNS trigger AS $$
      BEGIN
        IF OLD.ended_at IS NULL THEN
          INSERT INTO continue_logouts (id, client_id, sub, next_at, created_at) VALUES ('cvl_' || md5(random()::text || clock_timestamp()::text), OLD.client_id, OLD.sub, 'epoch', now());
        END IF;
        RETURN OLD;
      END $$ LANGUAGE plpgsql;
      CREATE TRIGGER continue_grants_gone BEFORE DELETE ON continue_grants FOR EACH ROW EXECUTE FUNCTION continue_tell();
      CREATE TABLE continue_reports (
        id          text        PRIMARY KEY,
        client_id   text        NOT NULL REFERENCES continue_clients (id) ON DELETE CASCADE,
        user_id     text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        why         text        NOT NULL,
        created_at  timestamptz NOT NULL
      );
      CREATE TABLE continue_staff_log (
        id          text        PRIMARY KEY,
        client_id   text        NOT NULL,
        staff_id    text        NOT NULL,
        what        text        NOT NULL,
        at          timestamptz NOT NULL
      );
    `,
  },
  {
    // Music from partners (registers/music.v1.json): tracks handed out, the partner's download links while they last,
    // what to tell the partner (a code per person, never an id), the track each posted video carries, and Pixabay tracks
    // staff picked.
    id: 'm2_009_music',
    sql: `
      CREATE TABLE music_seen (
        key        text        PRIMARY KEY,
        source     text        NOT NULL,
        title      text        NOT NULL,
        artists    jsonb       NOT NULL DEFAULT '[]',
        seconds    integer     NOT NULL,
        mood       text,
        cover      text,
        explicit   boolean     NOT NULL DEFAULT false,
        at         timestamptz NOT NULL
      );
      CREATE TABLE music_links (
        key        text        PRIMARY KEY,
        url        text        NOT NULL,
        expires_at timestamptz NOT NULL
      );
      CREATE TABLE music_events (
        id         text        PRIMARY KEY,
        customer   text        NOT NULL,
        track_id   text        NOT NULL,
        kind       text        NOT NULL,
        at         timestamptz NOT NULL
      );
      CREATE TABLE music_uses (
        video_id   text        PRIMARY KEY,
        track_key  text        NOT NULL,
        at         timestamptz NOT NULL
      );
      CREATE INDEX music_uses_track ON music_uses (track_key);
      CREATE TABLE music_picked (
        key         text        PRIMARY KEY,
        title       text        NOT NULL,
        artists     jsonb       NOT NULL DEFAULT '[]',
        seconds     integer     NOT NULL,
        mood        text,
        page_url    text        NOT NULL,
        file_key    text        NOT NULL,
        state       text        NOT NULL,
        added_by    text        NOT NULL,
        approved_by text,
        down_why    text,
        created_at  timestamptz NOT NULL,
        decided_at  timestamptz
      );
    `,
  },
];
