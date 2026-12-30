import type { Db } from './db';
import { m1Migrations } from './lanes/m1';
import { m2Migrations } from './lanes/m2';
import { m3Migrations } from './lanes/m3';
import { m4Migrations } from './lanes/m4';
import { m5Migrations } from './lanes/m5';
import { noticeMigrations } from './lanes/notice';

/**
 * Migrations run in order, once each, recorded in schema_migrations.
 * Never edit a migration that has been merged: add a new one.
 */
export const migrations: Array<{ id: string; sql: string }> = [
  {
    id: '001_event_log',
    sql: `
      CREATE TABLE events (
        stream      text        NOT NULL,
        seq         bigint      NOT NULL,
        id          text        PRIMARY KEY,
        type        text        NOT NULL,
        version     integer     NOT NULL,
        occurred_at timestamptz NOT NULL,
        recorded_at timestamptz NOT NULL DEFAULT now(),
        actor_kind  text        NOT NULL,
        actor_id    text        NOT NULL,
        subject     text        NOT NULL,
        op_id       text,
        payload     jsonb       NOT NULL,
        prev_hash   char(64)    NOT NULL,
        hash        char(64)    NOT NULL,
        UNIQUE (stream, seq)
      );
      CREATE INDEX events_subject ON events (subject);
      CREATE INDEX events_type ON events (type);

      -- The event log is append-only: nothing changes quietly; corrections are new events.
      CREATE FUNCTION events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'events are append-only';
      END;
      $$;
      CREATE TRIGGER events_no_update BEFORE UPDATE OR DELETE ON events
        FOR EACH ROW EXECUTE FUNCTION events_append_only();

      -- Each outbox operation is applied once only; a retry returns the stored result.
      CREATE TABLE applied_ops (
        op_id      text        PRIMARY KEY,
        user_id    text        NOT NULL,
        kind       text        NOT NULL,
        result     jsonb       NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: '002_identity',
    sql: `
      -- YuhID accounts. Email is kept only for sign-in; no birth date is ever stored (L4).
      CREATE TABLE users (
        id         text        PRIMARY KEY,
        email      text        NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      -- One-time sign-in links: only a hash of the token is kept.
      CREATE TABLE email_links (
        token_hash char(64)    PRIMARY KEY,
        email      text        NOT NULL,
        expires_at timestamptz NOT NULL,
        used_at    timestamptz
      );
      -- Sessions: only a hash of the token is kept.
      CREATE TABLE sessions (
        token_hash  char(64)    PRIMARY KEY,
        user_id     text        NOT NULL REFERENCES users (id),
        created_at  timestamptz NOT NULL DEFAULT now(),
        expires_at  timestamptz NOT NULL,
        revoked_at  timestamptz
      );
      CREATE INDEX sessions_user ON sessions (user_id);
    `,
  },
  {
    id: '003_usernames_age',
    sql: `
      -- Usernames (Username and Handle Framework): one current name per owner; old names stay
      -- the owner's forever and redirect, and are never reissued to anyone else.
      CREATE TABLE usernames (
        name       text        PRIMARY KEY,
        owner_id   text        NOT NULL REFERENCES users (id),
        status     text        NOT NULL CHECK (status IN ('current', 'previous')),
        claimed_at timestamptz NOT NULL
      );
      CREATE UNIQUE INDEX usernames_one_current ON usernames (owner_id) WHERE status = 'current';
      ALTER TABLE users ADD COLUMN username_changed_at timestamptz;
      -- Age check (L4): only adult yes, method and date are kept, never a birth date or document.
      ALTER TABLE users ADD COLUMN age_checked_at timestamptz;
      ALTER TABLE users ADD COLUMN age_method text;
      CREATE TABLE age_checks (
        id           text        PRIMARY KEY,
        user_id      text        NOT NULL REFERENCES users (id),
        method       text        NOT NULL,
        provider     text        NOT NULL,
        provider_ref text        NOT NULL,
        status       text        NOT NULL CHECK (status IN ('pending', 'passed')),
        created_at   timestamptz NOT NULL,
        finished_at  timestamptz
      );
      CREATE INDEX age_checks_user ON age_checks (user_id);
    `,
  },
  {
    id: '004_person_names',
    sql: `
      -- Real name (never shown to other members, never searchable) and the public display name (L19).
      ALTER TABLE users ADD COLUMN real_name text;
      ALTER TABLE users ADD COLUMN display_name text;
      ALTER TABLE users ADD COLUMN real_name_changed_at timestamptz;
    `,
  },
  {
    id: '005_connections',
    sql: `
      -- Staff roles for YuhShi's private side, and the state of every partner connection.
      -- Keys never live here: only which fields are filled (the vault holds the values).
      CREATE TABLE staff (
        user_id  text        PRIMARY KEY REFERENCES users (id),
        roles    text[]      NOT NULL,
        added_at timestamptz NOT NULL
      );
      CREATE TABLE connections (
        connector_id  text        NOT NULL,
        environment   text        NOT NULL CHECK (environment IN ('test', 'live')),
        fields_set    text[]      NOT NULL DEFAULT '{}',
        countries     text[]      NOT NULL DEFAULT '{}',
        last_test_at  timestamptz,
        last_test_ok  boolean,
        last_test_msg text,
        updated_by    text        NOT NULL,
        updated_at    timestamptz NOT NULL,
        PRIMARY KEY (connector_id, environment)
      );
    `,
  },
  {
    id: '006_connection_safeguards',
    sql: `
      -- Signed contract on file before going live, and two different staff for every live switch.
      ALTER TABLE connections ADD COLUMN contract_ref text;
      ALTER TABLE connections ADD COLUMN contract_signed_on date;
      CREATE TABLE connection_approvals (
        id           text        PRIMARY KEY,
        connector_id text        NOT NULL,
        environment  text        NOT NULL CHECK (environment IN ('test', 'live')),
        countries    text[]      NOT NULL,
        requested_by text        NOT NULL,
        requested_at timestamptz NOT NULL,
        decided_by   text,
        decided_at   timestamptz,
        status       text        NOT NULL CHECK (status IN ('waiting', 'approved', 'withdrawn'))
      );
    `,
  },
  {
    id: '007_passkeys_sessions',
    sql: `
      -- Passkeys (only the public half), one-use challenges, and sessions you can see and end per device.
      CREATE TABLE passkeys (
        id           text        PRIMARY KEY,
        user_id      text        NOT NULL REFERENCES users (id),
        public_key   text        NOT NULL,
        counter      bigint      NOT NULL DEFAULT 0,
        transports   text[]      NOT NULL DEFAULT '{}',
        name         text        NOT NULL,
        created_at   timestamptz NOT NULL,
        last_used_at timestamptz
      );
      CREATE INDEX passkeys_user ON passkeys (user_id);
      CREATE TABLE webauthn_challenges (
        id         text        PRIMARY KEY,
        user_id    text,
        challenge  text        NOT NULL,
        purpose    text        NOT NULL CHECK (purpose IN ('register', 'signin')),
        expires_at timestamptz NOT NULL,
        used_at    timestamptz
      );
      ALTER TABLE sessions ADD COLUMN id text;
      ALTER TABLE sessions ADD COLUMN method text NOT NULL DEFAULT 'email-link';
      ALTER TABLE sessions ADD COLUMN device_name text;
      CREATE UNIQUE INDEX sessions_id ON sessions (id);
      ALTER TABLE email_links ADD COLUMN next_path text;
    `,
  },
  {
    id: '008_outside_sign_in',
    sql: `
      -- Outside sign-in (L17): matched by the provider's permanent number, never by email.
      -- One-use flows keep only hashes of the state; any name from the provider is sealed and read once.
      CREATE TABLE sign_in_flows (
        id             text        PRIMARY KEY,
        provider       text        NOT NULL CHECK (provider IN ('google', 'microsoft', 'apple')),
        intent         text        NOT NULL CHECK (intent IN ('signin', 'link')),
        user_id        text        REFERENCES users (id),
        state_hash     text        NOT NULL UNIQUE,
        nonce          text        NOT NULL,
        code_verifier  text        NOT NULL,
        next_path      text,
        device_name    text,
        created_at     timestamptz NOT NULL,
        expires_at     timestamptz NOT NULL,
        used_at        timestamptz
      );
      CREATE TABLE outside_accounts (
        provider          text        NOT NULL CHECK (provider IN ('google', 'microsoft', 'apple')),
        subject           text        NOT NULL, -- scrambled lookup value, never the provider's raw id
        user_id           text        NOT NULL REFERENCES users (id),
        added_at          timestamptz NOT NULL,
        last_used_at      timestamptz,
        revoke_token_seal text,
        PRIMARY KEY (provider, subject)
      );
      CREATE INDEX outside_accounts_user ON outside_accounts (user_id);
      CREATE UNIQUE INDEX outside_accounts_one_per_provider ON outside_accounts (user_id, provider);
      CREATE TABLE outside_pending (
        token_hash  text        PRIMARY KEY,
        provider    text        NOT NULL,
        subject     text        NOT NULL,
        email       text        NOT NULL,
        next_path   text,
        expires_at  timestamptz NOT NULL,
        used_at     timestamptz
      );
      CREATE TABLE name_prefills (
        user_id     text        PRIMARY KEY REFERENCES users (id),
        name_seal   text        NOT NULL,
        expires_at  timestamptz NOT NULL
      );
    `,
  },
  {
    id: '009_exchange_media',
    sql: `
      -- Exchange and chat media on YuhShi's servers (G9): deleted after 90 days unless every person in the
      -- exchange saved it. Only the storage key is kept here; the file is in file storage.
      CREATE TABLE media_items (
        id            text        PRIMARY KEY,
        exchange_id   text        NOT NULL,
        owner_id      text        NOT NULL REFERENCES users (id),
        participants  text[]      NOT NULL,
        saved_by      text[]      NOT NULL DEFAULT '{}',
        storage_key   text        NOT NULL,
        bytes         bigint      NOT NULL,
        stored_at     timestamptz NOT NULL,
        deleted_at    timestamptz
      );
      CREATE INDEX media_items_expiry ON media_items (stored_at) WHERE deleted_at IS NULL;
    `,
  },
  {
    id: '010_lock_keys',
    sql: `
      -- One key per person for work kept locked on a shared phone after sign-out (W3). The key is sealed
      -- with the platform key and handed only to the signed-in owner, so locked work stays unreadable on
      -- the phone until its owner signs in again.
      CREATE TABLE lock_keys (
        user_id     text        PRIMARY KEY REFERENCES users (id),
        sealed_key  text        NOT NULL,
        created_at  timestamptz NOT NULL
      );
    `,
  },
  {
    id: '011_safety',
    sql: `
      -- YuhSafe (W4): blocks, reports, decisions and appeals. Reviewers never see who reported, and the
      -- reported person never learns it. A report hides the thing from the reporter at once.
      CREATE TABLE blocks (
        blocker_id  text        NOT NULL REFERENCES users (id),
        blocked_id  text        NOT NULL REFERENCES users (id),
        created_at  timestamptz NOT NULL,
        PRIMARY KEY (blocker_id, blocked_id)
      );
      CREATE INDEX blocks_blocked ON blocks (blocked_id);
      CREATE TABLE reports (
        id            text        PRIMARY KEY,
        reporter_id   text        NOT NULL REFERENCES users (id),
        target_id     text        REFERENCES users (id),
        subject_kind  text        NOT NULL,
        subject_id    text,
        reason        text        NOT NULL,
        note          text,
        queue         text        NOT NULL,
        status        text        NOT NULL DEFAULT 'open',
        created_at    timestamptz NOT NULL,
        decision_id   text
      );
      CREATE INDEX reports_open ON reports (queue, created_at) WHERE status = 'open';
      CREATE INDEX reports_reporter ON reports (reporter_id, created_at);
      CREATE TABLE hidden_items (
        user_id       text        NOT NULL REFERENCES users (id),
        subject_kind  text        NOT NULL,
        subject_id    text        NOT NULL,
        created_at    timestamptz NOT NULL,
        PRIMARY KEY (user_id, subject_kind, subject_id)
      );
      CREATE TABLE decisions (
        id           text        PRIMARY KEY,
        report_id    text        NOT NULL REFERENCES reports (id),
        reviewer_id  text        NOT NULL REFERENCES users (id),
        target_id    text        REFERENCES users (id),
        outcome      text        NOT NULL,
        rule         text        NOT NULL,
        decided_at   timestamptz NOT NULL,
        until        timestamptz,
        reversed_at  timestamptz
      );
      CREATE INDEX decisions_target ON decisions (target_id, decided_at);
      CREATE TABLE appeals (
        id            text        PRIMARY KEY,
        decision_id   text        NOT NULL REFERENCES decisions (id),
        appellant_id  text        NOT NULL REFERENCES users (id),
        note          text,
        status        text        NOT NULL DEFAULT 'open',
        outcome       text,
        reviewer_id   text        REFERENCES users (id),
        created_at    timestamptz NOT NULL,
        decided_at    timestamptz,
        UNIQUE (decision_id, appellant_id)
      );
      CREATE INDEX appeals_open ON appeals (created_at) WHERE status = 'open';
    `,
  },
  {
    id: '012_giving_settings',
    sql: `
      -- Giving (L25, W4): each member's own controls. Receiving is off until the member turns it on after
      -- the age check. A self-pause can be lengthened but never shortened. A raised monthly limit waits
      -- before it applies; a lowered one applies at once.
      CREATE TABLE giving_settings (
        user_id               text        PRIMARY KEY REFERENCES users (id),
        receiving             boolean     NOT NULL DEFAULT false,
        monthly_limit_minor   integer,
        pending_limit_minor   integer,
        pending_limit_from    timestamptz,
        cooling_off           boolean     NOT NULL DEFAULT false,
        paused_until          timestamptz,
        updated_at            timestamptz NOT NULL
      );
      -- Gifts held for a person to review (fraud signals); never refused by a machine.
      CREATE TABLE gift_reviews (
        id            text        PRIMARY KEY,
        given_id      text        NOT NULL,
        giver_id      text        NOT NULL REFERENCES users (id),
        recipient_id  text        NOT NULL REFERENCES users (id),
        signals       text        NOT NULL,
        status        text        NOT NULL DEFAULT 'open',
        created_at    timestamptz NOT NULL,
        decided_at    timestamptz,
        reviewer_id   text        REFERENCES users (id)
      );
      CREATE INDEX gift_reviews_open ON gift_reviews (created_at) WHERE status = 'open';
    `,
  },
  {
    id: '013_profile_photos',
    sql: `
      -- Profile and cover photos (L26). Status: checking, shown, held (a person reviews) or refused (the
      -- picture is deleted at once; only the reason stays). A replaced or removed photo is deleted, row and
      -- file. Photos are never written to the event log.
      CREATE TABLE profile_photos (
        id          text        PRIMARY KEY,
        user_id     text        NOT NULL REFERENCES users (id),
        kind        text        NOT NULL,
        status      text        NOT NULL,
        file_key    text,
        bytes       integer     NOT NULL,
        reason      text,
        rule        text,
        created_at  timestamptz NOT NULL,
        checked_at  timestamptz
      );
      CREATE INDEX profile_photos_user ON profile_photos (user_id, kind, status);
      CREATE INDEX profile_photos_held ON profile_photos (created_at) WHERE status = 'held';
      CREATE TABLE photo_settings (
        user_id   text  PRIMARY KEY REFERENCES users (id),
        profile   text  NOT NULL DEFAULT 'connected',
        cover     text  NOT NULL DEFAULT 'connected'
      );
    `,
  },
  {
    id: '014_profile_pictures',
    sql: `
      -- What each person shows as their picture (L26): photo, YuhShi avatar or initials, and their avatar parts.
      CREATE TABLE profile_pictures (
        user_id     text        PRIMARY KEY REFERENCES users (id),
        use         text        NOT NULL DEFAULT 'initials',
        avatar      text,
        updated_at  timestamptz NOT NULL
      );
    `,
  },
  {
    id: '015_profile_covers',
    sql: `
      -- The cover each person shows (L26): photo, YuhShi cover or none, and their YuhShi cover parts.
      ALTER TABLE profile_pictures ADD COLUMN cover_use text NOT NULL DEFAULT 'none';
      ALTER TABLE profile_pictures ADD COLUMN cover text;
    `,
  },
  {
    id: '016_image_scan',
    sql: `
      -- YuhShi's own image scan service (L26, W5). Each photo is stored only as clean WebP rebuilds at the
      -- widths listed in sizes; scanned_by records the checks and versions behind its decision.
      ALTER TABLE profile_photos ADD COLUMN sizes text;
      ALTER TABLE profile_photos ADD COLUMN scanned_by text;
      ALTER TABLE profile_photos ADD COLUMN scan_attempts integer NOT NULL DEFAULT 0;
      -- Fingerprint lists (child-protection bodies' lists and YuhShi's own confirmed cases): fingerprints only,
      -- never pictures, never linked to a member.
      CREATE TABLE picture_fingerprints (
        list text NOT NULL,
        kind text NOT NULL CHECK (kind IN ('md5', 'sha1', 'pdq')),
        value text NOT NULL,
        added_at timestamptz NOT NULL,
        PRIMARY KEY (list, kind, value)
      );
      CREATE INDEX picture_fingerprints_value ON picture_fingerprints (kind, value);
    `,
  },
  {
    id: '017_cases',
    sql: `
      -- YuhSafe cases from outside the in-app reports (registers/cases.v1.json): mail to safety@, appeals@,
      -- lawenforcement@ and copyright@, copyright notices and counter-notices, trademark claims, brand reports and
      -- username review. Decided only by a person; nobody decides a case about themselves.
      CREATE TABLE cases (
        id              text        PRIMARY KEY,
        kind            text        NOT NULL,
        source          text        NOT NULL,
        queue           text        NOT NULL,
        status          text        NOT NULL DEFAULT 'open',
        subject_user_id text        REFERENCES users (id),
        subject_ref     text,
        filed_by        text        REFERENCES users (id),
        contact_email   text,
        body            jsonb       NOT NULL,
        created_at      timestamptz NOT NULL,
        due_at          timestamptz NOT NULL,
        decided_at      timestamptz,
        decided_by      text        REFERENCES users (id),
        outcome         text,
        note            text,
        act_at          timestamptz,
        delete_after    timestamptz NOT NULL
      );
      CREATE INDEX cases_open ON cases (queue, due_at) WHERE status = 'open';
      CREATE INDEX cases_email ON cases (contact_email, created_at);
      -- A decision can come from a case (a copyright removal) as well as from a report.
      ALTER TABLE decisions ALTER COLUMN report_id DROP NOT NULL;
      ALTER TABLE decisions ADD COLUMN case_id text REFERENCES cases (id);
      -- Usernames held for a trademark owner: nobody else can take them.
      CREATE TABLE name_holds (
        name     text        PRIMARY KEY,
        case_id  text        NOT NULL REFERENCES cases (id),
        held_at  timestamptz NOT NULL
      );
      -- Photos withheld for a copyright notice are kept, unseen, so they can be put back after a counter-notice.
      ALTER TABLE profile_photos ADD COLUMN withheld_case text REFERENCES cases (id);
      -- Sessions started on a shared phone end sooner and keep nothing to remember the person by.
      ALTER TABLE sessions ADD COLUMN shared boolean NOT NULL DEFAULT false;
    `,
  },
  {
    id: '018_shared_phone_sign_in',
    sql: `
      -- The shared-phone choice made before a sign-in link or an outside sign-in is kept with it, so the
      -- session that starts later on that phone is a shared-phone session.
      ALTER TABLE email_links ADD COLUMN shared boolean NOT NULL DEFAULT false;
      ALTER TABLE sign_in_flows ADD COLUMN shared boolean NOT NULL DEFAULT false;
    `,
  },  {
    id: '019_exchanges',
    sql: `
      -- The account's country (stamps, matching, availability). Changed at most once every 30 days.
      ALTER TABLE users ADD COLUMN country text;
      ALTER TABLE users ADD COLUMN country_changed_at timestamptz;
      -- A YuhShi (registers/exchanges.v1.json). Only ids, choices and times: the words live in exchange_turns.
      CREATE TABLE exchanges (
        id           text        PRIMARY KEY,
        asker_id     text        NOT NULL REFERENCES users(id),
        partner_id   text        REFERENCES users(id),
        status       text        NOT NULL,
        length       text        NOT NULL,
        matching     text        NOT NULL,
        prompt       text,
        asked_to     text        REFERENCES users(id),
        created_at   timestamptz NOT NULL,
        matched_at   timestamptz,
        due_at       timestamptz NOT NULL,
        completed_at timestamptz,
        ended_at     timestamptz,
        ended_by     text,
        kept_by      text[]      NOT NULL DEFAULT '{}',
        merged_into  text
      );
      CREATE INDEX exchanges_matching ON exchanges (status, created_at);
      CREATE INDEX exchanges_people ON exchanges (asker_id, partner_id);
      CREATE TABLE exchange_turns (
        exchange_id  text        NOT NULL REFERENCES exchanges(id),
        user_id      text        NOT NULL REFERENCES users(id),
        step         text        NOT NULL,
        words        text,
        card         text,
        created_at   timestamptz NOT NULL,
        delete_after timestamptz NOT NULL,
        PRIMARY KEY (exchange_id, user_id, step)
      );
      -- Passport stamps: awarded only by the server, once per country and kind.
      CREATE TABLE passport_stamps (
        user_id     text        NOT NULL REFERENCES users(id),
        country     text        NOT NULL,
        kind        text        NOT NULL,
        exchange_id text,
        awarded_at  timestamptz NOT NULL,
        PRIMARY KEY (user_id, country, kind)
      );
      -- One person's yes to keeping in touch; a Mutual Yes is both directions.
      CREATE TABLE keep_in_touch (
        user_id     text        NOT NULL REFERENCES users(id),
        other_id    text        NOT NULL REFERENCES users(id),
        exchange_id text,
        at          timestamptz NOT NULL,
        PRIMARY KEY (user_id, other_id)
      );
    `,
  },  {
    id: '020_exchange_media',
    sql: `
      -- Photo and voice turns (W6.2). Exchange photos go through the same scan as profile photos.
      ALTER TABLE profile_photos ADD COLUMN exchange_id text;
      ALTER TABLE exchange_turns ADD COLUMN photo_id text;
      ALTER TABLE exchange_turns ADD COLUMN media_id text;
      ALTER TABLE media_items ADD COLUMN content_type text;
      -- Languages a person chooses to show for Shared language (at most five).
      ALTER TABLE users ADD COLUMN languages text[] NOT NULL DEFAULT '{}';
      -- Private feedback after a YuhShi: never shown to the other person.
      CREATE TABLE exchange_feedback (
        exchange_id text        NOT NULL REFERENCES exchanges(id),
        user_id     text        NOT NULL REFERENCES users(id),
        about_id    text        NOT NULL REFERENCES users(id),
        choices     text[]      NOT NULL,
        at          timestamptz NOT NULL,
        PRIMARY KEY (exchange_id, user_id)
      );
    `,
  },  {
    id: '021_save_ok',
    sql: `
      -- Create and Save (L27): the person who sent a turn says whether the other person may save it.
      ALTER TABLE exchange_turns ADD COLUMN save_ok boolean NOT NULL DEFAULT false;
    `,
  },
  {
    id: '022_video_turns',
    sql: `
      -- Video and sign-language turns (W6.4, L27). Voice notes are 'voice' and shown at once; videos wait for
      -- YuhShi's own scan of sampled frames, like photos ('checking', 'held', 'shown', 'refused', 'escalated').
      ALTER TABLE media_items ADD COLUMN kind text NOT NULL DEFAULT 'voice';
      ALTER TABLE media_items ADD COLUMN status text NOT NULL DEFAULT 'shown';
      ALTER TABLE media_items ADD COLUMN seconds real;
      ALTER TABLE media_items ADD COLUMN width integer;
      ALTER TABLE media_items ADD COLUMN height integer;
      ALTER TABLE media_items ADD COLUMN reason text;
      ALTER TABLE media_items ADD COLUMN rule text;
      ALTER TABLE media_items ADD COLUMN scanned_by text;
      ALTER TABLE media_items ADD COLUMN checked_at timestamptz;
      ALTER TABLE media_items ADD COLUMN scan_attempts integer NOT NULL DEFAULT 0;
      CREATE INDEX media_items_checking ON media_items (stored_at) WHERE status = 'checking';
      ALTER TABLE exchange_turns ADD COLUMN video_id text;
      ALTER TABLE exchange_turns ADD COLUMN signed boolean NOT NULL DEFAULT false;
    `,
  },
  {
    id: '023_video_posts',
    sql: `
      -- YuhGlints and YuhYarns (L28). Copies made on the phone, cleaned on the server, checked frame by frame before
      -- anyone sees them; a person reviews a new account's first 3 public videos and anything a check holds.
      CREATE TABLE video_uploads (
        id           text        PRIMARY KEY,
        owner_id     text        NOT NULL REFERENCES users(id),
        format       text        NOT NULL,
        copy         text        NOT NULL,
        storage_key  text        NOT NULL,
        content_type text        NOT NULL,
        bytes        bigint      NOT NULL,
        seconds      real        NOT NULL,
        width        integer     NOT NULL,
        height       integer     NOT NULL,
        created_at   timestamptz NOT NULL,
        used_by      text
      );
      CREATE TABLE video_posts (
        id              text        PRIMARY KEY,
        owner_id        text        NOT NULL REFERENCES users(id),
        format          text        NOT NULL,
        status          text        NOT NULL,
        visibility      text        NOT NULL,
        comments        text        NOT NULL,
        hold_comments   boolean     NOT NULL DEFAULT false,
        open_to_requests boolean    NOT NULL DEFAULT false,
        title           text,
        description     text,
        language        text,
        country         text,
        seconds         real        NOT NULL,
        width           integer     NOT NULL,
        height          integer     NOT NULL,
        copies          jsonb       NOT NULL,
        cover_key       text,
        rule            text,
        reason          text,
        scanned_by      text,
        scan_attempts   integer     NOT NULL DEFAULT 0,
        reviewed_by     text,
        appealed        boolean     NOT NULL DEFAULT false,
        removed_at      timestamptz,
        created_at      timestamptz NOT NULL,
        posted_at       timestamptz,
        deleted_at      timestamptz
      );
      CREATE INDEX video_posts_feed ON video_posts (format, posted_at) WHERE status = 'posted';
      CREATE INDEX video_posts_owner ON video_posts (owner_id, created_at);
      CREATE TABLE video_reactions (
        video_id text NOT NULL REFERENCES video_posts(id),
        user_id  text NOT NULL REFERENCES users(id),
        kind     text NOT NULL,
        at       timestamptz NOT NULL,
        PRIMARY KEY (video_id, user_id)
      );
      CREATE TABLE video_comments (
        id       text PRIMARY KEY,
        video_id text NOT NULL REFERENCES video_posts(id),
        user_id  text NOT NULL REFERENCES users(id),
        words    text NOT NULL,
        status   text NOT NULL,
        at       timestamptz NOT NULL
      );
      CREATE INDEX video_comments_video ON video_comments (video_id, at);
      -- Keep up with: private both ways, no public list or number.
      CREATE TABLE keep_up (
        user_id    text NOT NULL REFERENCES users(id),
        creator_id text NOT NULL REFERENCES users(id),
        at         timestamptz NOT NULL,
        PRIMARY KEY (user_id, creator_id)
      );
      -- Viewing history: used only to make sets, kept 90 days, seen, paused and cleared by the person.
      CREATE TABLE video_views (
        user_id  text NOT NULL REFERENCES users(id),
        video_id text NOT NULL REFERENCES video_posts(id),
        at       timestamptz NOT NULL,
        PRIMARY KEY (user_id, video_id)
      );
      CREATE TABLE video_hidden (
        user_id  text NOT NULL REFERENCES users(id),
        target   text NOT NULL,
        at       timestamptz NOT NULL,
        PRIMARY KEY (user_id, target)
      );
      ALTER TABLE users ADD COLUMN video_history_paused boolean NOT NULL DEFAULT false;
    `,
  },
  {
    id: '024_loudness',
    sql: `
      -- Even volume (registers/video.v1.json loudness): how loud each video and voice note is, measured once when it
      -- arrives (ITU-R BS.1770-4), so every player can play it at the same level. Removed with the file.
      ALTER TABLE video_uploads ADD COLUMN loudness jsonb;
      ALTER TABLE video_posts ADD COLUMN loudness jsonb;
      ALTER TABLE video_posts ADD COLUMN music boolean NOT NULL DEFAULT false;
      ALTER TABLE media_items ADD COLUMN loudness jsonb;
    `,
  },
  {
    id: '025_captions',
    sql: `
      -- Captions and dual captions (registers/video.v1.json captions): up to two languages of timed lines, written by
      -- the creator or made on the phone (marked machine-made). Kept with the video and removed with it.
      ALTER TABLE video_posts ADD COLUMN captions jsonb;
    `,
  },
  {
    id: '026_save_to_phone',
    sql: `
      -- Save to phone for Glints and Yarns (registers/video.v1.json saveToPhone): others may save a video only when its
      -- creator allows it. Off by default.
      ALTER TABLE video_posts ADD COLUMN saveable boolean NOT NULL DEFAULT false;
    `,
  },

  {
    id: '027_sign_in_security',
    sql: `
      -- Sign-Up and Sign-In Framework (owner, 2026-12-03). Email or phone, each confirmed with a 6-digit code; the other
      -- asked as a second way back in (Do later allowed). Phone numbers are sealed (AES-GCM, key in the vault) and found
      -- by a keyed hash; never shown to other members, searched or used to find contacts.
      ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
      ALTER TABLE users ADD COLUMN email_confirmed_at timestamptz;
      UPDATE users SET email_confirmed_at = created_at WHERE email IS NOT NULL;
      ALTER TABLE users ADD COLUMN phone_hash text UNIQUE;
      ALTER TABLE users ADD COLUMN phone_sealed text;
      ALTER TABLE users ADD COLUMN phone_last2 text;
      ALTER TABLE users ADD COLUMN phone_confirmed_at timestamptz;
      -- Passwords: Argon2id only, never the password.
      ALTER TABLE users ADD COLUMN password_hash text;
      ALTER TABLE users ADD COLUMN password_set_at timestamptz;
      -- Sign-up: finished when the person agrees; an unfinished account can only continue sign-up.
      ALTER TABLE users ADD COLUMN signup_completed_at timestamptz;
      UPDATE users SET signup_completed_at = created_at;
      -- "Keep your account safe": Do later and its reminders.
      ALTER TABLE users ADD COLUMN safe_later_at timestamptz;
      ALTER TABLE users ADD COLUMN safe_snoozed_until timestamptz;
      ALTER TABLE users ADD COLUMN safe_card_dismissed_at timestamptz;
      ALTER TABLE users ADD COLUMN safe_notified_at timestamptz;
      -- After a recovery: 24 restricted hours.
      ALTER TABLE users ADD COLUMN restricted_until timestamptz;
      -- "Someone else got into my account": everything stops until recovery.
      ALTER TABLE users ADD COLUMN frozen_at timestamptz;
      -- Sessions: how they started, Confirm it's you, and the end of a session that was removed.
      ALTER TABLE sessions ADD COLUMN confirmed_until timestamptz;
      ALTER TABLE sessions ADD COLUMN remember boolean NOT NULL DEFAULT true;
      -- 6-digit codes, by email or text message: only a hash of the code and of where it went.
      CREATE TABLE sign_in_codes (
        id          text        PRIMARY KEY,
        purpose     text        NOT NULL CHECK (purpose IN ('sign-in', 'add-contact', 'confirm', 'recover')),
        channel     text        NOT NULL CHECK (channel IN ('email', 'phone')),
        target_hash text        NOT NULL,
        target      text,
        code_hash   text        NOT NULL,
        user_id     text,
        tries       integer     NOT NULL DEFAULT 0,
        next_path   text,
        shared      boolean     NOT NULL DEFAULT false,
        created_at  timestamptz NOT NULL,
        expires_at  timestamptz NOT NULL,
        used_at     timestamptz
      );
      CREATE INDEX sign_in_codes_target ON sign_in_codes (target_hash, created_at);
      -- Wrong tries: a growing wait after 5, never a wipe. Keyed by account or by a hash of what was typed.
      CREATE TABLE sign_in_waits (
        key        text        PRIMARY KEY,
        failures   integer     NOT NULL DEFAULT 0,
        wait_until timestamptz,
        updated_at timestamptz NOT NULL
      );
      -- One recovery code and 10 backup codes, each kept only as a hash and used once.
      CREATE TABLE recovery_codes (
        user_id    text        NOT NULL REFERENCES users (id),
        kind       text        NOT NULL CHECK (kind IN ('recovery', 'backup')),
        code_hash  text        NOT NULL,
        created_at timestamptz NOT NULL,
        used_at    timestamptz,
        PRIMARY KEY (user_id, code_hash)
      );
      -- The 3 Passport Friends a person chose to help them back in; 2 must approve.
      CREATE TABLE recovery_friends (
        user_id    text        NOT NULL REFERENCES users (id),
        friend_id  text        NOT NULL REFERENCES users (id),
        added_at   timestamptz NOT NULL,
        PRIMARY KEY (user_id, friend_id)
      );
      -- Getting back in: the way, its wait, approvals, and the one-time secret that finishes it on the new device.
      CREATE TABLE recovery_requests (
        id           text        PRIMARY KEY,
        user_id      text        NOT NULL REFERENCES users (id),
        method       text        NOT NULL,
        status       text        NOT NULL CHECK (status IN ('waiting-approvals', 'waiting', 'ready', 'done', 'cancelled', 'refused')),
        secret_hash  text        NOT NULL,
        ready_at     timestamptz,
        partner_ref  text,
        approvals    text[]      NOT NULL DEFAULT '{}',
        created_at   timestamptz NOT NULL,
        ended_at     timestamptz
      );
      CREATE INDEX recovery_requests_user ON recovery_requests (user_id, created_at);
      -- Approve on another device and QR sign-in: the new device waits; a signed-in device approves.
      CREATE TABLE device_approvals (
        id           text        PRIMARY KEY,
        user_id      text,
        code_hash    text        NOT NULL,
        poll_hash    text        NOT NULL,
        device_name  text,
        status       text        NOT NULL CHECK (status IN ('waiting', 'approved', 'declined', 'used')),
        approved_by  text,
        created_at   timestamptz NOT NULL,
        expires_at   timestamptz NOT NULL
      );
    `,
  },
  {
    id: '028_identity_partner_result',
    sql: `
      -- Real ID-check partners (Sign-Up and Sign-In Framework, decision F): a partner that answers by callback leaves
      -- only yes or no here, already compared with the account's real name. The partner's reference is kept sealed.
      ALTER TABLE recovery_requests ADD COLUMN partner_outcome text CHECK (partner_outcome IN ('match', 'no-match', 'failed'));
    `,
  },
  {
    id: '029_video_saves',
    sql: `
      -- Creator-only totals (owner, 2026-12-08): who saved a video to their phone, once each, so its creator can see how
      -- many from 5 and never who. Gone with the video or the account.
      CREATE TABLE video_saves (
        video_id text        NOT NULL REFERENCES video_posts (id) ON DELETE CASCADE,
        user_id  text        NOT NULL,
        at       timestamptz NOT NULL,
        PRIMARY KEY (video_id, user_id)
      );
    `,
  },
  {
    id: '030_two_step',
    sql: `
      -- Two-step check, 2FA (Sign-Up and Sign-In Framework; owner, 2026-12-03): an authenticator app (TOTP, the secret
      -- sealed with the vault key) or a security key (a WebAuthn credential that never signs in alone). A device that
      -- passed the check is trusted for 30 days by a token kept only as a hash.
      ALTER TABLE users ADD COLUMN totp_sealed text;
      ALTER TABLE users ADD COLUMN totp_pending_sealed text;
      ALTER TABLE users ADD COLUMN totp_on_at timestamptz;
      ALTER TABLE users ADD COLUMN totp_last_step bigint;
      ALTER TABLE passkeys ADD COLUMN kind text NOT NULL DEFAULT 'passkey' CHECK (kind IN ('passkey', 'security-key'));
      ALTER TABLE sign_in_flows ADD COLUMN trust_hash text;
      CREATE TABLE trusted_devices (
        id          text        PRIMARY KEY,
        user_id     text        NOT NULL REFERENCES users (id),
        token_hash  text        NOT NULL UNIQUE,
        created_at  timestamptz NOT NULL,
        expires_at  timestamptz NOT NULL
      );
      CREATE INDEX trusted_devices_user ON trusted_devices (user_id);
      CREATE TABLE two_step_tickets (
        id           text        PRIMARY KEY,
        token_hash   text        NOT NULL UNIQUE,
        user_id      text        NOT NULL REFERENCES users (id),
        method       text        NOT NULL,
        is_new       boolean     NOT NULL DEFAULT false,
        next_path    text,
        shared       boolean     NOT NULL DEFAULT false,
        device_name  text,
        tries        integer     NOT NULL DEFAULT 0,
        created_at   timestamptz NOT NULL,
        expires_at   timestamptz NOT NULL,
        used_at      timestamptz
      );
    `,
  },

  {
    id: '031_create_topics',
    sql: `
      -- ＋ Create, YuhShi mode (owner, 2026-12-09): ask for a YuhShi with one chosen country (all 195 equal) and a
      -- YuhTopic, and start with the camera off. The topic's hashtag is added if the YuhShi is dropped.
      ALTER TABLE exchanges ADD COLUMN wanted_country text;
      ALTER TABLE exchanges ADD COLUMN topic text;
      ALTER TABLE exchanges ADD COLUMN camera_off boolean NOT NULL DEFAULT false;
      -- A video's YuhTopic (Title Case) and its hashtags (lower case, own field; never in comments or messages).
      ALTER TABLE video_posts ADD COLUMN topic text;
      ALTER TABLE video_posts ADD COLUMN hashtags text[] NOT NULL DEFAULT '{}';
      CREATE INDEX video_posts_topic ON video_posts (lower(topic), created_at) WHERE topic IS NOT NULL;
    `,
  },
  {
    id: '032_edits',
    sql: `
      -- Editing and change rules (owner, 2026-12-09; registers/edits.v1.json).
      -- Comments: edited within 15 minutes, at most 5 times; Edited shows only if someone had seen them first.
      ALTER TABLE video_comments ADD COLUMN edits integer NOT NULL DEFAULT 0;
      ALTER TABLE video_comments ADD COLUMN edited_at timestamptz;
      ALTER TABLE video_comments ADD COLUMN first_seen_at timestamptz;
      -- Earlier versions of words (comments, a video's title, description, YuhTopic and hashtags): kept 30 days for
      -- safety review and the creator's own restore, never shown to anyone else, then deleted.
      CREATE TABLE word_versions (
        id         text        PRIMARY KEY,
        kind       text        NOT NULL CHECK (kind IN ('comment', 'video')),
        subject_id text        NOT NULL,
        owner_id   text        NOT NULL REFERENCES users (id),
        words      jsonb       NOT NULL,
        saved_at   timestamptz NOT NULL
      );
      CREATE INDEX word_versions_subject ON word_versions (subject_id, saved_at);
      -- Creators' own translations of a video's title and description, per language (Language Bridge).
      CREATE TABLE video_translations (
        video_id    text NOT NULL REFERENCES video_posts (id) ON DELETE CASCADE,
        lang        text NOT NULL,
        title       text,
        description text,
        updated_at  timestamptz NOT NULL,
        PRIMARY KEY (video_id, lang)
      );
      -- Names: display name every 7 days, a name in the person's own script, one free username change in the first
      -- 7 days, undo a username change within 24 hours, and an optional name pronunciation clip (profile only).
      ALTER TABLE users ADD COLUMN display_name_changed_at timestamptz;
      ALTER TABLE users ADD COLUMN display_name_script text;
      ALTER TABLE users ADD COLUMN username_free_used boolean NOT NULL DEFAULT false;
      ALTER TABLE users ADD COLUMN username_before text;
      ALTER TABLE users ADD COLUMN username_undo_until timestamptz;
      ALTER TABLE users ADD COLUMN pronunciation_key text;
      ALTER TABLE users ADD COLUMN pronunciation_type text;
    `,
  },
  {
    id: '033_replies',
    sql: `
      -- Replies in comment threads (owner, 2026-12-08 and 2026-12-09): one level under each top comment.
      -- parent_id is the top comment; reply_to is the person the reply answers ("Replying to @name").
      ALTER TABLE video_comments ADD COLUMN parent_id text REFERENCES video_comments (id) ON DELETE CASCADE;
      ALTER TABLE video_comments ADD COLUMN reply_to text REFERENCES users (id);
      CREATE INDEX video_comments_parent ON video_comments (parent_id, at) WHERE parent_id IS NOT NULL;
      -- A removed top comment with replies stays as "Comment removed" (status 'removed', no words) so the replies are kept.
    `,
  },
  {
    id: '034_turns_and_notifications',
    sql: `
      -- YuhShi exchange turns (owner, 2026-12-09): words edited until the other person opens the turn (15 minutes,
      -- 5 edits, no label); removed for everyone within 24 hours as "Turn removed", never once reported or finished.
      ALTER TABLE exchange_turns ADD COLUMN edits integer NOT NULL DEFAULT 0;
      ALTER TABLE exchange_turns ADD COLUMN edited_at timestamptz;
      ALTER TABLE exchange_turns ADD COLUMN opened_at timestamptz;
      ALTER TABLE exchange_turns ADD COLUMN removed_at timestamptz;
      ALTER TABLE word_versions DROP CONSTRAINT IF EXISTS word_versions_kind_check;
      ALTER TABLE word_versions ADD CONSTRAINT word_versions_kind_check CHECK (kind IN ('comment', 'video', 'turn'));
      -- Notifications (registers/notifications.v1.json): about people and your own things, never popularity.
      CREATE TABLE notifications (
        id        text        PRIMARY KEY,
        user_id   text        NOT NULL REFERENCES users (id),
        kind      text        NOT NULL,
        subject   text        NOT NULL,
        actor_id  text        REFERENCES users (id),
        link      jsonb       NOT NULL DEFAULT '{}',
        at        timestamptz NOT NULL,
        read_at   timestamptz
      );
      CREATE INDEX notifications_user ON notifications (user_id, at DESC);
      -- Each person's choice per kind; a kind not listed follows the register's default.
      ALTER TABLE users ADD COLUMN notify jsonb NOT NULL DEFAULT '{}';
    `,
  },
  {
    id: '035_links_and_except',
    sql: `
      -- Web addresses (owner, 2026-12-09; registers/addresses.v1.json items): each video has a random code, the part
      -- of its address that finds it (yuhshi.com/glint/<code>); search is off unless the creator turns it on.
      ALTER TABLE video_posts ADD COLUMN code text;
      CREATE UNIQUE INDEX video_posts_code ON video_posts (code) WHERE code IS NOT NULL;
      ALTER TABLE video_posts ADD COLUMN searchable boolean NOT NULL DEFAULT false;
      -- Except… : people who can't watch this video; they are never told.
      ALTER TABLE video_posts ADD COLUMN except_ids text[] NOT NULL DEFAULT '{}';
    `,
  },
  {
    id: '036_yuhshi_now',
    sql: `
      -- YuhHop (owner, 2026-12-09; registers/now.v1.json). Gender is the person's own description, used only for
      -- matching they choose; never shown publicly, never searchable. The plan the person pays for (billing sets it).
      ALTER TABLE users ADD COLUMN gender text;
      ALTER TABLE users ADD COLUMN pass_plan text NOT NULL DEFAULT 'free';
      -- People waiting for a match; dropped when they stop asking (30 seconds without a check).
      CREATE TABLE now_queue (
        user_id   text        PRIMARY KEY REFERENCES users (id),
        country   text,
        gender    text,
        wants     text        NOT NULL DEFAULT 'anyone',
        countries text[]      NOT NULL DEFAULT '{}',
        learning  text,
        speaks    text[]      NOT NULL DEFAULT '{}',
        joined_at timestamptz NOT NULL,
        seen_at   timestamptz NOT NULL
      );
      -- Calls: who, when, and how they ended. Never the picture or sound (only the evidence on Report).
      CREATE TABLE now_calls (
        id         text        PRIMARY KEY,
        a_id       text        NOT NULL REFERENCES users (id),
        b_id       text        NOT NULL REFERENCES users (id),
        started_at timestamptz NOT NULL,
        a_ready    boolean     NOT NULL DEFAULT false,
        b_ready    boolean     NOT NULL DEFAULT false,
        ended_at   timestamptz,
        ended_by   text,
        end_reason text
      );
      CREATE INDEX now_calls_a ON now_calls (a_id, started_at);
      CREATE INDEX now_calls_b ON now_calls (b_id, started_at);
      -- Connection messages between the two phones of a call (offer, answer, relay candidates); deleted when taken.
      CREATE TABLE now_signals (
        id         text        PRIMARY KEY,
        call_id    text        NOT NULL REFERENCES now_calls (id),
        to_id      text        NOT NULL,
        kind       text        NOT NULL,
        body       jsonb       NOT NULL,
        created_at timestamptz NOT NULL
      );
      CREATE INDEX now_signals_to ON now_signals (to_id, created_at);
      -- Evidence sent with a Report: the reported person's picture from the last seconds, for the safety team only.
      CREATE TABLE now_evidence (
        report_id    text        PRIMARY KEY,
        call_id      text        NOT NULL REFERENCES now_calls (id),
        keys         text[]      NOT NULL,
        created_at   timestamptz NOT NULL,
        delete_after timestamptz NOT NULL
      );
    `,
  },
  {
    id: '037_yarn_archive',
    sql: `
      -- The private YuhYarn archive (owner, 2026-12-08): on by default; switched off, stories are deleted after 24 hours.
      ALTER TABLE users ADD COLUMN yarn_archive boolean NOT NULL DEFAULT true;
    `,
  },
  {
    id: '038_report_from',
    sql: `
      -- Report from content (owner, 2026-12-11): the video or YuhShi a report was made from, for the reviewer.
      ALTER TABLE reports ADD COLUMN from_kind text;
      ALTER TABLE reports ADD COLUMN from_id text;
    `,
  },
  {
    id: '039_comment_reactions',
    sql: `
      -- Private reactions on comments (owner, 2026-12-11; L23): only the comment's writer sees totals, from 5, never who.
      CREATE TABLE comment_reactions (
        comment_id text NOT NULL REFERENCES video_comments(id) ON DELETE CASCADE,
        user_id    text NOT NULL REFERENCES users(id),
        kind       text NOT NULL,
        at         timestamptz NOT NULL,
        PRIMARY KEY (comment_id, user_id)
      );
    `,
  },
  {
    id: '040_comment_media',
    sql: `
      -- Photos, voice notes and short videos in comments (owner, 2026-12-11): checked like YuhShi turn media, kept as
      -- long as the comment and deleted with it or with the video. Never under the 90-day exchange rule (that rule
      -- covers exchange media only). One attachment, or one YuhShi sticker, per comment.
      ALTER TABLE media_items ALTER COLUMN exchange_id DROP NOT NULL;
      ALTER TABLE media_items ADD COLUMN video_id text;
      ALTER TABLE media_items ADD COLUMN comment_id text;
      ALTER TABLE profile_photos ADD COLUMN video_id text;
      ALTER TABLE profile_photos ADD COLUMN comment_id text;
      ALTER TABLE video_comments ADD COLUMN attachment_kind text;
      ALTER TABLE video_comments ADD COLUMN attachment_id text;
      CREATE INDEX media_items_comment ON media_items (video_id, comment_id) WHERE video_id IS NOT NULL;
      CREATE INDEX profile_photos_comment ON profile_photos (video_id, comment_id) WHERE video_id IS NOT NULL;
    `,
  },
  {
    id: '041_engagement_levels',
    sql: `
      -- Public engagement levels (owner, 2026-12-11; registers/video.v1.json engagement). viewers counts different
      -- people who watched, each once, and is never lowered when someone clears or pauses their watch history.
      -- video_engagement keeps the word and mineral each video shows (ids, never numbers) and, while a level is
      -- lower than shown, since when, so a level falls only after 7 days below. Worked out every hour.
      ALTER TABLE video_posts ADD COLUMN viewers integer NOT NULL DEFAULT 0;
      UPDATE video_posts v SET viewers = (SELECT count(*) FROM video_views w JOIN users u ON u.id = w.user_id WHERE w.video_id = v.id AND w.user_id <> v.owner_id AND u.age_checked_at IS NOT NULL);
      CREATE TABLE video_engagement (
        video_id  text        PRIMARY KEY REFERENCES video_posts (id) ON DELETE CASCADE,
        levels    jsonb       NOT NULL,
        at        timestamptz NOT NULL
      );
    `,
  },
  {
    id: '042_meet_spotlight',
    sql: `
      -- YuhMeet (MVP2, owner 2026-12-16; registers/meet.v1.json): hidden until the person switches it on, their chosen
      -- interests (ids from the register) and a short intro checked like YuhComments.
      ALTER TABLE users ADD COLUMN meet_visible boolean NOT NULL DEFAULT false;
      ALTER TABLE users ADD COLUMN interests text[] NOT NULL DEFAULT '{}';
      ALTER TABLE users ADD COLUMN meet_intro text;
      CREATE INDEX users_meet ON users (meet_visible) WHERE meet_visible;
      -- YuhSpotlight: staff choose, the creator says yes or no; shown only after yes, until the creator takes it out.
      CREATE TABLE spotlight (
        video_id    text        PRIMARY KEY REFERENCES video_posts (id) ON DELETE CASCADE,
        chosen_by   text        NOT NULL REFERENCES users (id),
        reason      text        NOT NULL,
        asked_at    timestamptz NOT NULL,
        answer      text        CHECK (answer IN ('yes', 'no')),
        answered_at timestamptz,
        removed_at  timestamptz
      );
    `,
  },
  {
    id: '043_yuhgo_yuhcheck',
    sql: `
      -- YuhGo (owner 2026-12-08, MVP2; registers/calls.v1.json): a private call between two people who keep up with each
      -- other uses the same call record as YuhHop. kind tells them apart; a YuhGo rings (answered_at empty) until the
      -- other answers, declines or ringSeconds pass. A short break (YuhCheck's Take a Break) is shown to the other side.
      ALTER TABLE now_calls ADD COLUMN kind text NOT NULL DEFAULT 'hop' CHECK (kind IN ('hop', 'go'));
      ALTER TABLE now_calls ADD COLUMN answered_at timestamptz;
      ALTER TABLE now_calls ADD COLUMN a_break boolean NOT NULL DEFAULT false;
      ALTER TABLE now_calls ADD COLUMN b_break boolean NOT NULL DEFAULT false;
      CREATE INDEX now_calls_kind ON now_calls (kind, started_at);
    `,
  },
  {
    id: '044_call_wrap_up',
    sql: `
      -- Wrap Up in 5 Minutes (YuhCheck, owner 2026-12-16): when someone chose it, so both sides see the same quiet
      -- countdown. Nothing ends by itself.
      ALTER TABLE now_calls ADD COLUMN wrap_at timestamptz;
    `,
  },
  {
    id: '045_gyuhgo_rooms',
    sql: `
      -- G-YuhGo (owner 2026-12-16; registers/calls.v1.json gyuhgo): a private group call of up to 10 people. The
      -- picture and sound go through YuhShi's own group server (LiveKit); this only keeps who is in the room.
      CREATE TABLE go_rooms (
        id         text        PRIMARY KEY,
        host_id    text        NOT NULL REFERENCES users (id),
        started_at timestamptz NOT NULL,
        ended_at   timestamptz,
        ended_by   text,
        end_reason text,
        wrap_at    timestamptz
      );
      -- Each person rung into a room: ringing, then in, declined or no-answer; in, then left or removed (Block, Report).
      CREATE TABLE go_room_people (
        room_id    text        NOT NULL REFERENCES go_rooms (id),
        user_id    text        NOT NULL REFERENCES users (id),
        state      text        NOT NULL CHECK (state IN ('ringing', 'in', 'declined', 'no-answer', 'left', 'removed')),
        invited_at timestamptz NOT NULL,
        joined_at  timestamptz,
        left_at    timestamptz,
        on_break   boolean     NOT NULL DEFAULT false,
        PRIMARY KEY (room_id, user_id)
      );
      CREATE INDEX go_room_people_user ON go_room_people (user_id, state);
    `,
  },
  {
    id: '046_yuhevents',
    sql: `
      -- YuhEvents (MVP2, owner 2026-12-16; registers/events.v1.json): online events with registration, reminders,
      -- attendance and an event room on YuhShi's own group server. Times are kept in UTC; screens show the reader's.
      CREATE TABLE yuh_events (
        id           text        PRIMARY KEY,
        host_id      text        NOT NULL REFERENCES users (id),
        title        text        NOT NULL,
        about        text,
        topic        text        NOT NULL,
        place        text,
        language     text,
        starts_at    timestamptz NOT NULL,
        minutes      integer     NOT NULL,
        audience     text        NOT NULL CHECK (audience IN ('public', 'keep-ups')),
        extras       boolean     NOT NULL DEFAULT false,
        created_at   timestamptz NOT NULL,
        updated_at   timestamptz NOT NULL,
        cancelled_at timestamptz,
        started_at   timestamptz,
        ended_at     timestamptz
      );
      CREATE INDEX yuh_events_starts ON yuh_events (starts_at);
      CREATE INDEX yuh_events_host ON yuh_events (host_id, starts_at);
      -- Who is going, who came, who is on stage and who raised a hand. going_at empty = not going (cancelled).
      CREATE TABLE yuh_event_people (
        event_id   text        NOT NULL REFERENCES yuh_events (id),
        user_id    text        NOT NULL REFERENCES users (id),
        going_at   timestamptz,
        reminded   text[]      NOT NULL DEFAULT '{}',
        joined_at  timestamptz,
        left_at    timestamptz,
        attended   boolean     NOT NULL DEFAULT false,
        on_stage   boolean     NOT NULL DEFAULT false,
        invited_at timestamptz,
        hand_at    timestamptz,
        removed_at timestamptz,
        PRIMARY KEY (event_id, user_id)
      );
      CREATE INDEX yuh_event_people_user ON yuh_event_people (user_id, going_at);
    `,
  },
  {
    id: '047_yuhspace',
    sql: `
      -- YuhSpace part 1 (MVP2 5.5, owner 2026-12-16; registers/spaces.v1.json): communities with four access models,
      -- eight roles, membership, a feed, discussions, a library, events, contact and moderation.
      CREATE TABLE yuh_spaces (
        id         text        PRIMARY KEY,
        founder_id text        NOT NULL REFERENCES users (id),
        name       text        NOT NULL,
        about      text,
        type       text        NOT NULL,
        access     text        NOT NULL CHECK (access IN ('open', 'approval', 'invitation', 'read-only')),
        places     text[]      NOT NULL DEFAULT '{}',
        languages  text[]      NOT NULL DEFAULT '{}',
        rules      text[]      NOT NULL DEFAULT '{}',
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        deleted_at timestamptz
      );
      CREATE INDEX yuh_spaces_founder ON yuh_spaces (founder_id);
      CREATE TABLE yuh_space_members (
        space_id           text        NOT NULL REFERENCES yuh_spaces (id),
        user_id            text        NOT NULL REFERENCES users (id),
        role               text        NOT NULL CHECK (role IN ('founder', 'owner', 'administrator', 'moderator', 'host', 'contributor', 'member', 'guest')),
        joined_at          timestamptz NOT NULL,
        notify_discussions boolean     NOT NULL DEFAULT true,
        notify_events      boolean     NOT NULL DEFAULT true,
        PRIMARY KEY (space_id, user_id)
      );
      CREATE INDEX yuh_space_members_user ON yuh_space_members (user_id);
      -- Asking to join (approval spaces) and invitations (from moderators); answered ones are kept as a record.
      CREATE TABLE yuh_space_asks (
        space_id    text        NOT NULL REFERENCES yuh_spaces (id),
        user_id     text        NOT NULL REFERENCES users (id),
        kind        text        NOT NULL CHECK (kind IN ('request', 'invite')),
        by_id       text        NOT NULL REFERENCES users (id),
        at          timestamptz NOT NULL,
        answered_at timestamptz,
        answer      boolean,
        PRIMARY KEY (space_id, user_id, kind)
      );
      CREATE TABLE yuh_space_bans (
        space_id text        NOT NULL REFERENCES yuh_spaces (id),
        user_id  text        NOT NULL REFERENCES users (id),
        by_id    text        NOT NULL REFERENCES users (id),
        at       timestamptz NOT NULL,
        PRIMARY KEY (space_id, user_id)
      );
      CREATE TABLE yuh_space_posts (
        id         text        PRIMARY KEY,
        space_id   text        NOT NULL REFERENCES yuh_spaces (id),
        author_id  text        NOT NULL REFERENCES users (id),
        body       text        NOT NULL,
        video_id   text,
        created_at timestamptz NOT NULL,
        hidden_at  timestamptz,
        hidden_by  text
      );
      CREATE INDEX yuh_space_posts_space ON yuh_space_posts (space_id, created_at);
      CREATE TABLE yuh_space_discussions (
        id         text        PRIMARY KEY,
        space_id   text        NOT NULL REFERENCES yuh_spaces (id),
        author_id  text        NOT NULL REFERENCES users (id),
        title      text        NOT NULL,
        body       text        NOT NULL,
        created_at timestamptz NOT NULL,
        last_at    timestamptz NOT NULL,
        pinned     boolean     NOT NULL DEFAULT false,
        locked     boolean     NOT NULL DEFAULT false,
        hidden_at  timestamptz,
        hidden_by  text
      );
      CREATE INDEX yuh_space_discussions_space ON yuh_space_discussions (space_id, last_at);
      CREATE TABLE yuh_space_replies (
        id            text        PRIMARY KEY,
        discussion_id text        NOT NULL REFERENCES yuh_space_discussions (id),
        space_id      text        NOT NULL REFERENCES yuh_spaces (id),
        author_id     text        NOT NULL REFERENCES users (id),
        body          text        NOT NULL,
        created_at    timestamptz NOT NULL,
        hidden_at     timestamptz,
        hidden_by     text
      );
      CREATE INDEX yuh_space_replies_discussion ON yuh_space_replies (discussion_id, created_at);
      CREATE TABLE yuh_space_library (
        id         text        PRIMARY KEY,
        space_id   text        NOT NULL REFERENCES yuh_spaces (id),
        added_by   text        NOT NULL REFERENCES users (id),
        title      text        NOT NULL,
        note       text,
        video_id   text,
        created_at timestamptz NOT NULL,
        removed_at timestamptz
      );
      CREATE TABLE yuh_space_contacts (
        id         text        PRIMARY KEY,
        space_id   text        NOT NULL REFERENCES yuh_spaces (id),
        from_id    text        NOT NULL REFERENCES users (id),
        body       text        NOT NULL,
        created_at timestamptz NOT NULL,
        handled_at timestamptz
      );
      -- A space's events are YuhEvents only its members see.
      ALTER TABLE yuh_events ADD COLUMN space_id text REFERENCES yuh_spaces (id);
      ALTER TABLE yuh_events DROP CONSTRAINT yuh_events_audience_check;
      ALTER TABLE yuh_events ADD CONSTRAINT yuh_events_audience_check CHECK (audience IN ('public', 'keep-ups', 'space'));
    `,
  },
  {
    id: '048_yuhspace_chat_rooms',
    sql: `
      -- YuhSpace part 2 (owner 2026-12-16: "Channels", "Drop-in live rooms", "Hosts and above"): chat channels and
      -- drop-in rooms on YuhShi's own group server. Rooms are never recorded.
      CREATE TABLE yuh_space_channels (
        id         text        PRIMARY KEY,
        space_id   text        NOT NULL REFERENCES yuh_spaces (id),
        name       text        NOT NULL,
        general    boolean     NOT NULL DEFAULT false,
        created_by text        NOT NULL REFERENCES users (id),
        created_at timestamptz NOT NULL,
        deleted_at timestamptz
      );
      CREATE UNIQUE INDEX yuh_space_channels_general ON yuh_space_channels (space_id) WHERE general;
      CREATE TABLE yuh_space_messages (
        id         text        PRIMARY KEY,
        channel_id text        NOT NULL REFERENCES yuh_space_channels (id),
        space_id   text        NOT NULL REFERENCES yuh_spaces (id),
        author_id  text        NOT NULL REFERENCES users (id),
        body       text        NOT NULL,
        created_at timestamptz NOT NULL,
        deleted_at timestamptz,
        hidden_at  timestamptz,
        hidden_by  text
      );
      CREATE INDEX yuh_space_messages_channel ON yuh_space_messages (channel_id, created_at, id);
      CREATE TABLE yuh_space_rooms (
        id         text        PRIMARY KEY,
        space_id   text        NOT NULL REFERENCES yuh_spaces (id),
        title      text        NOT NULL,
        opened_by  text        NOT NULL REFERENCES users (id),
        opened_at  timestamptz NOT NULL,
        closed_at  timestamptz
      );
      CREATE INDEX yuh_space_rooms_open ON yuh_space_rooms (space_id) WHERE closed_at IS NULL;
      CREATE TABLE yuh_space_room_people (
        room_id    text        NOT NULL REFERENCES yuh_space_rooms (id),
        user_id    text        NOT NULL REFERENCES users (id),
        joined_at  timestamptz NOT NULL,
        seen_at    timestamptz NOT NULL,
        left_at    timestamptz,
        on_stage   boolean     NOT NULL DEFAULT false,
        hand_at    timestamptz,
        invited_at timestamptz,
        removed_at timestamptz,
        PRIMARY KEY (room_id, user_id)
      );
    `,
  },
  {
    id: '049_yuhkin',
    sql: `
      -- YuhKin (MVP2; owner 2026-12-16: "YuhShi's list + proposals", "Discover › YuhInterests", "Feed + linked spaces and
      -- events"; registers/kin.v1.json): one worldwide group per interest, plus groups members propose and staff approve.
      CREATE TABLE kin_groups (
        id            text        PRIMARY KEY,
        interest      text        NOT NULL,
        core          boolean     NOT NULL DEFAULT false,
        name          text,
        about         text,
        proposed_by   text        REFERENCES users (id),
        created_at    timestamptz NOT NULL,
        approved_at   timestamptz,
        approved_by   text,
        declined_at   timestamptz,
        decline_reason text,
        removed_at    timestamptz
      );
      CREATE INDEX kin_groups_interest ON kin_groups (interest);
      CREATE TABLE kin_members (
        group_id  text        NOT NULL REFERENCES kin_groups (id),
        user_id   text        NOT NULL REFERENCES users (id),
        joined_at timestamptz NOT NULL,
        PRIMARY KEY (group_id, user_id)
      );
      CREATE INDEX kin_members_user ON kin_members (user_id);
      CREATE TABLE kin_posts (
        id         text        PRIMARY KEY,
        group_id   text        NOT NULL REFERENCES kin_groups (id),
        author_id  text        NOT NULL REFERENCES users (id),
        body       text        NOT NULL,
        created_at timestamptz NOT NULL,
        deleted_at timestamptz,
        hidden_at  timestamptz,
        hidden_by  text
      );
      CREATE INDEX kin_posts_group ON kin_posts (group_id, created_at);
      -- A YuhSpace may link to one YuhKin group (shown there unless it is invitation-only).
      ALTER TABLE yuh_spaces ADD COLUMN kin_id text REFERENCES kin_groups (id);
    `,
  },
  {
    id: '050_yuhpoints',
    sql: `
      -- YuhPoints (MVP2 section 9; owner 2026-12-16; registers/points.v1.json): one ledger line per change, with its
      -- source (which decides whether it can ever be cashed out) and what earned it. A thing earns once: the same
      -- rule and reference cannot be written twice for a person.
      CREATE TABLE points_ledger (
        id         text        PRIMARY KEY,
        user_id    text        NOT NULL REFERENCES users (id),
        amount     integer     NOT NULL CHECK (amount <> 0),
        source     text        NOT NULL,
        rule       text        NOT NULL,
        ref        text        NOT NULL,
        at         timestamptz NOT NULL,
        UNIQUE (user_id, rule, ref)
      );
      CREATE INDEX points_ledger_user ON points_ledger (user_id, at);
    `,
  },
  {
    id: '051_yuhgifts_points',
    sql: `
      -- Send YuhGift with YuhPoints (owner, 2026-12-16; registers/points.v1.json gifts). One row per person a gift
      -- reaches: a gift to a G-YuhGo room is two rows (host and speaker) with one send_id. What the giver paid is kept
      -- by bucket (spending-only first, then cashable), so what reaches the receiver keeps its source. A gift with fraud
      -- signals is held for a person to review (gift_reviews); the receiver gets nothing until it is released.
      CREATE TABLE gifts_given (
        id             text        PRIMARY KEY,
        send_id        text        NOT NULL,
        gift_id        text        NOT NULL,
        giver_id       text        NOT NULL REFERENCES users (id),
        recipient_id   text        NOT NULL REFERENCES users (id),
        place          text        NOT NULL,
        place_id       text        NOT NULL,
        room_role      text,
        paid_with      text        NOT NULL DEFAULT 'points',
        from_spending  integer     NOT NULL DEFAULT 0,
        from_cashable  integer     NOT NULL DEFAULT 0,
        received       integer     NOT NULL DEFAULT 0,
        status         text        NOT NULL,
        created_at     timestamptz NOT NULL,
        decided_at     timestamptz
      );
      CREATE INDEX gifts_given_recipient ON gifts_given (recipient_id, created_at);
      CREATE INDEX gifts_given_giver ON gifts_given (giver_id, created_at);
      CREATE INDEX gifts_given_place ON gifts_given (place, place_id, created_at);
      -- How a gift paid with money arrives: as cashable points or kept for a cash payout (Pro and above).
      ALTER TABLE giving_settings ADD COLUMN gift_choice text NOT NULL DEFAULT 'points';
      -- Cash-out requests: cashable points only, once a calendar month, paid by the licensed payout partner.
      CREATE TABLE points_payouts (
        id            text        PRIMARY KEY,
        user_id       text        NOT NULL REFERENCES users (id),
        points        integer     NOT NULL CHECK (points > 0),
        amount_minor  integer     NOT NULL CHECK (amount_minor > 0),
        month         text        NOT NULL,
        status        text        NOT NULL,
        requested_at  timestamptz NOT NULL,
        UNIQUE (user_id, month)
      );
    `,
  },
  {
    id: '052_text_yarns',
    sql: `
      -- Text YuhYarns (MVP2 decision 5, owner 2026-12-16): words on a colour card, posted like a video YuhYarn with no
      -- file. { words, card } for a text YuhYarn; null for every video.
      ALTER TABLE video_posts ADD COLUMN card jsonb;
    `,
  },
  {
    id: '053_call_on_weak',
    sql: `
      -- When a two-person call was really on (both clear in YuhHop, answered in YuhGo), for passport stamps; and when a
      -- side's weak connection switches the call to sound only (registers/calls.v1.json weakConnection).
      ALTER TABLE now_calls ADD COLUMN on_at timestamptz;
      ALTER TABLE now_calls ADD COLUMN a_weak_from timestamptz;
      ALTER TABLE now_calls ADD COLUMN b_weak_from timestamptz;
      -- Someone chose Keep video during the countdown: the call stays on video and is not switched again.
      ALTER TABLE now_calls ADD COLUMN weak_kept boolean NOT NULL DEFAULT false;
    `,
  },
  {
    id: '054_saved_lists',
    sql: `
      -- Save to a list (owner, 2026-12-17): Watch later and Favourites for everyone, and lists people make, each
      -- public or private. Names stay here, never in the permanent log.
      CREATE TABLE saved_lists (
        id         text PRIMARY KEY,
        owner_id   text NOT NULL REFERENCES users(id),
        kind       text NOT NULL CHECK (kind IN ('later', 'favourites', 'own')),
        name       text,
        visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        deleted_at timestamptz
      );
      CREATE UNIQUE INDEX saved_lists_builtin ON saved_lists (owner_id, kind) WHERE kind <> 'own' AND deleted_at IS NULL;
      CREATE INDEX saved_lists_owner ON saved_lists (owner_id) WHERE deleted_at IS NULL;
      CREATE TABLE saved_list_items (
        list_id  text NOT NULL REFERENCES saved_lists(id),
        video_id text NOT NULL REFERENCES video_posts(id),
        at       timestamptz NOT NULL,
        PRIMARY KEY (list_id, video_id)
      );
      CREATE INDEX saved_list_items_video ON saved_list_items (video_id);
    `,
  },
  {
    id: '055_saved_lists_more',
    sql: `
      -- Lists you manage (owner, 2026-12-17, "Apply and build all"): your own order, newest or oldest saved first, and a
      -- short code for a public list's address (yuhshi.com/@username/lists/{code}).
      ALTER TABLE saved_lists ADD COLUMN position integer NOT NULL DEFAULT 0;
      ALTER TABLE saved_lists ADD COLUMN sort text NOT NULL DEFAULT 'newest' CHECK (sort IN ('newest', 'oldest'));
      ALTER TABLE saved_lists ADD COLUMN code text;
      CREATE UNIQUE INDEX saved_lists_code ON saved_lists (code) WHERE code IS NOT NULL;
    `,
  },
  {
    id: '056_comment_pin_translate',
    sql: `
      -- YuhComments in the YouTube style (owner, 2026-12-17): the creator pins one comment per video (with its history),
      -- and comments can be read in the reader's language (B23 typed-text translation, kept per language).
      ALTER TABLE video_posts ADD COLUMN pinned_comment_id text;
      CREATE TABLE comment_pins (
        id bigserial PRIMARY KEY,
        video_id text NOT NULL,
        comment_id text,
        by_id text NOT NULL,
        action text NOT NULL CHECK (action IN ('pin', 'unpin')),
        at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX comment_pins_video ON comment_pins (video_id, at);
      ALTER TABLE video_comments ADD COLUMN lang text;
      CREATE TABLE comment_translations (
        comment_id text NOT NULL,
        lang text NOT NULL,
        words text NOT NULL,
        source text NOT NULL,
        at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (comment_id, lang)
      );
      -- GIFs YuhShi handed out from a free partner (owner, 2026-12-17): a YuhComment carries only one of these.
      CREATE TABLE gifs_seen (
        key text PRIMARY KEY,
        partner text NOT NULL,
        partner_id text NOT NULL,
        title text NOT NULL DEFAULT '',
        preview jsonb NOT NULL,
        full_file jsonb NOT NULL,
        at timestamptz NOT NULL
      );
    `,
  },
  {
    id: '057_yuhblog',
    sql: `
      -- YuhBlog (B25, owner 2026-12-17): YuhShi's own voice. Staff write, a second staff member approves every post,
      -- and it goes live at its time; versions and every step are kept with who and when; unpublished posts answer 410.
      CREATE TABLE blog_topics (
        id text PRIMARY KEY,
        name text NOT NULL,
        about text NOT NULL DEFAULT '',
        cover_id text,
        created_by text NOT NULL,
        created_at timestamptz NOT NULL
      );
      CREATE TABLE blog_posts (
        id text PRIMARY KEY,
        slug text NOT NULL UNIQUE,
        status text NOT NULL CHECK (status IN ('draft', 'review', 'approved', 'scheduled', 'published', 'unpublished')),
        title text NOT NULL DEFAULT '',
        summary text NOT NULL DEFAULT '',
        words text NOT NULL DEFAULT '',
        in_short text[] NOT NULL DEFAULT '{}',
        cover_id text,
        cover_alt text NOT NULL DEFAULT '',
        topics text[] NOT NULL DEFAULT '{}',
        series_id text,
        series_part int,
        template text,
        author_id text NOT NULL,
        author_name text NOT NULL,
        approved_by text,
        publish_at timestamptz,
        same_local_time boolean NOT NULL DEFAULT false,
        embargo_until timestamptz,
        published_at timestamptz,
        updated_at timestamptz NOT NULL,
        correction text,
        corrected_at timestamptz,
        discussion text,
        letter boolean NOT NULL DEFAULT true,
        countries text[] NOT NULL DEFAULT '{}',
        -- What readers see: the last approved words (an edit or a correction waits for its own approval).
        live_title text,
        live_summary text,
        live_words text,
        live_in_short text[],
        live_cover_id text,
        live_cover_alt text,
        live_topics text[],
        submitted_by text,
        created_at timestamptz NOT NULL
      );
      CREATE INDEX blog_posts_live ON blog_posts (status, publish_at);
      CREATE TABLE blog_versions (
        id bigserial PRIMARY KEY,
        post_id text NOT NULL REFERENCES blog_posts (id),
        by_id text NOT NULL,
        title text NOT NULL,
        summary text NOT NULL,
        words text NOT NULL,
        at timestamptz NOT NULL
      );
      CREATE INDEX blog_versions_post ON blog_versions (post_id, at);
      CREATE TABLE blog_steps (
        id bigserial PRIMARY KEY,
        post_id text NOT NULL REFERENCES blog_posts (id),
        by_id text NOT NULL,
        step text NOT NULL,
        note text,
        at timestamptz NOT NULL
      );
      CREATE INDEX blog_steps_post ON blog_steps (post_id, at);
      CREATE TABLE blog_previews (
        id text PRIMARY KEY,
        post_id text NOT NULL REFERENCES blog_posts (id),
        token_hash text NOT NULL UNIQUE,
        ends_at timestamptz NOT NULL,
        made_by text NOT NULL
      );
      CREATE TABLE blog_helpful (
        post_id text NOT NULL REFERENCES blog_posts (id),
        lang text NOT NULL,
        answer text NOT NULL CHECK (answer IN ('yes', 'not-really')),
        note text,
        at timestamptz NOT NULL
      );
      CREATE TABLE blog_follows (
        user_id text NOT NULL REFERENCES users (id),
        topic_id text NOT NULL REFERENCES blog_topics (id),
        at timestamptz NOT NULL,
        PRIMARY KEY (user_id, topic_id)
      );
    `,
  },
  {
    id: '058_yuhfeedback',
    sql: `
      -- YuhFeedback (B26, LOCKED 2026-12-17): feedback for every part of YuhShi, seen only by YuhShi staff. Ratings are
      -- kept apart from suggestions; every staff look is logged; a person can send anonymously, edit and delete.
      CREATE TABLE feedback_items (
        id text PRIMARY KEY,
        user_id text REFERENCES users (id),
        anonymous boolean NOT NULL DEFAULT false,
        service text NOT NULL,
        screen text,
        kind text NOT NULL,
        words text NOT NULL,
        lang text NOT NULL,
        context jsonb NOT NULL DEFAULT '{}',
        tags text[] NOT NULL DEFAULT '{}',
        route text,
        status text NOT NULL DEFAULT 'received',
        reason text,
        group_id text,
        linked text,
        thanked_at timestamptz,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        closed_at timestamptz
      );
      CREATE INDEX feedback_items_desk ON feedback_items (service, status, created_at);
      CREATE INDEX feedback_items_person ON feedback_items (user_id, created_at);
      CREATE TABLE feedback_ratings (
        user_id text NOT NULL REFERENCES users (id),
        service text NOT NULL,
        stars int NOT NULL CHECK (stars BETWEEN 1 AND 5),
        better text,
        context jsonb NOT NULL DEFAULT '{}',
        at timestamptz NOT NULL,
        PRIMARY KEY (user_id, service)
      );
      CREATE TABLE feedback_views (
        id bigserial PRIMARY KEY,
        staff_id text NOT NULL,
        what text NOT NULL,
        at timestamptz NOT NULL
      );
      CREATE TABLE feedback_prompts (
        user_id text NOT NULL REFERENCES users (id),
        feature text NOT NULL,
        asked_at timestamptz NOT NULL,
        PRIMARY KEY (user_id, feature)
      );
      ALTER TABLE users ADD COLUMN feedback_never_ask boolean NOT NULL DEFAULT false;
    `,
  },
  {
    id: '059_rating_keep_up_settings',
    sql: `
      -- RATING (owner, 2026-12-17, LOCKED): translation ratings, seen only by staff; one per person per text, changeable.
      CREATE TABLE translation_ratings (
        user_id text NOT NULL REFERENCES users (id),
        text_kind text NOT NULL,
        text_id text NOT NULL,
        from_lang text NOT NULL,
        to_lang text NOT NULL,
        stars int NOT NULL CHECK (stars BETWEEN 1 AND 5),
        reason text,
        better text,
        at timestamptz NOT NULL,
        PRIMARY KEY (user_id, text_kind, text_id, to_lang)
      );
      CREATE INDEX translation_ratings_pair ON translation_ratings (from_lang, to_lang);
      -- "Offensive": the urgent fix queue; from 5 different people the translation is hidden for everyone until fixed.
      CREATE TABLE translation_urgent (
        text_kind text NOT NULL,
        text_id text NOT NULL,
        to_lang text NOT NULL,
        first_at timestamptz NOT NULL,
        fixed_at timestamptz,
        PRIMARY KEY (text_kind, text_id, to_lang)
      );
      ALTER TABLE users ADD COLUMN translation_prefs jsonb NOT NULL DEFAULT '{}';
      -- Keep up settings (LOCKED under RATING): private to the person; creators never read them.
      CREATE TABLE keep_up_settings (
        user_id text NOT NULL REFERENCES users (id),
        target_kind text NOT NULL,
        target_id text NOT NULL,
        setting jsonb NOT NULL,
        updated_at timestamptz NOT NULL,
        PRIMARY KEY (user_id, target_kind, target_id)
      );
    `,
  },
  {
    id: '060_rating_retranslate_phrases',
    sql: `
      -- RATING (LOCKED): a translation retranslated after low ratings and passing the checks says "Improved" to the
      -- people who rated it low, with a quiet dot (translation-improved).
      ALTER TABLE comment_translations ADD COLUMN improved_at timestamptz;
      -- "Tap a word" and "Learn this phrase": the person's own phrases, kept with their account, seen by no one else.
      CREATE TABLE saved_phrases (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users (id),
        original text NOT NULL,
        from_lang text NOT NULL,
        meaning text NOT NULL,
        to_lang text NOT NULL,
        note text,
        at timestamptz NOT NULL
      );
      CREATE INDEX saved_phrases_user ON saved_phrases (user_id, at DESC);
    `,
  },
  {
    id: '061_yuhblog_languages_letter',
    sql: `
      -- YuhBlog in every language (registers/blog.v1.json translation): made on approval for each language people can
      -- choose, checked before it shows; a language that failed shows the English post with "Not yet in your language".
      CREATE TABLE blog_translations (
        post_id text NOT NULL REFERENCES blog_posts (id),
        lang text NOT NULL,
        source text NOT NULL,
        title text NOT NULL,
        summary text NOT NULL,
        words text NOT NULL,
        in_short text[] NOT NULL DEFAULT '{}',
        passed boolean NOT NULL,
        failed text[] NOT NULL DEFAULT '{}',
        made_at timestamptz NOT NULL,
        PRIMARY KEY (post_id, lang)
      );
      -- The next YuhLetter issue: posts that go out with it once they are live (a second staff member approves each issue).
      CREATE TABLE blog_letter_queue (
        post_id text PRIMARY KEY REFERENCES blog_posts (id),
        queued_at timestamptz NOT NULL,
        issue_id text
      );
    `,
  },
  {
    // The copyright check (owner, 2026-12-10; registers/rights.v1.json): the free rights registry of song prints, and
    // the sections each video or sound matched. A registered song counts only once a legal reviewer approves it.
    id: '062_rights_registry',
    sql: `
      CREATE TABLE rights_songs (
        id text PRIMARY KEY,
        kind text NOT NULL,
        status text NOT NULL,
        title text NOT NULL,
        artist text NOT NULL,
        holder text,
        contact text,
        sent_by text REFERENCES users(id),
        case_id text,
        print bytea NOT NULL,
        seconds real NOT NULL,
        created_at timestamptz NOT NULL,
        decided_by text,
        decided_at timestamptz,
        note text
      );
      CREATE INDEX rights_songs_status ON rights_songs (status, created_at);
      CREATE INDEX rights_songs_sender ON rights_songs (sent_by, created_at DESC);
      CREATE TABLE sound_checks (
        file_id text PRIMARY KEY,
        owner_id text NOT NULL,
        sections jsonb NOT NULL,
        checked_at timestamptz NOT NULL
      );
    `,
  },
  {
    // YuhPub, Public Live (registers/pub.v1.json): the streams, who is watching (and who is on screen), live chat and
    // extra YuhPub hours. Built under rule 47; the media itself goes through YuhShi's room server once it is switched on.
    id: '063_yuhpub',
    sql: `
      CREATE TABLE pub_streams (
        id text PRIMARY KEY,
        host_id text NOT NULL REFERENCES users(id),
        title text,
        audience text NOT NULL,
        except_ids text[] NOT NULL DEFAULT '{}',
        invited_ids text[] NOT NULL DEFAULT '{}',
        country text,
        keep_replay boolean NOT NULL DEFAULT false,
        started_at timestamptz NOT NULL,
        ended_at timestamptz,
        end_reason text,
        counted_at timestamptz NOT NULL,
        used_minutes real NOT NULL DEFAULT 0,
        replay_status text,
        replay_key text
      );
      CREATE INDEX pub_streams_live ON pub_streams (ended_at, started_at DESC);
      CREATE INDEX pub_streams_host ON pub_streams (host_id, started_at DESC);
      CREATE TABLE pub_people (
        stream_id text NOT NULL REFERENCES pub_streams(id),
        user_id text NOT NULL REFERENCES users(id),
        joined_at timestamptz NOT NULL,
        seen_at timestamptz NOT NULL,
        left_at timestamptz,
        invited_at timestamptz,
        on_screen boolean NOT NULL DEFAULT false,
        removed_at timestamptz,
        PRIMARY KEY (stream_id, user_id)
      );
      CREATE TABLE pub_chat (
        id text PRIMARY KEY,
        stream_id text NOT NULL REFERENCES pub_streams(id),
        user_id text NOT NULL REFERENCES users(id),
        words text NOT NULL,
        at timestamptz NOT NULL,
        removed_at timestamptz
      );
      CREATE INDEX pub_chat_stream ON pub_chat (stream_id, at);
      CREATE TABLE pub_hour_credits (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users(id),
        minutes integer NOT NULL,
        source text NOT NULL,
        at timestamptz NOT NULL
      );
    `,
  },
  {
    // A vault that works with any hosting provider (registers/hosting.v1.json): each value sealed with AES-256-GCM under
    // a master key the server gets from its environment, never kept here. Google Cloud uses Secret Manager instead.
    id: '064_sealed_vault',
    sql: `
      CREATE TABLE sealed_vault (
        name text PRIMARY KEY,
        sealed text NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `,
  },
  {
    // YuhPub replays (registers/pub.v1.json replay): the room server's recorder, its finished file, the checks and the
    // 30 days a replay is kept for its host (unless the host keeps it).
    id: '065_pub_replays',
    sql: `
      ALTER TABLE pub_streams ADD COLUMN replay_egress text;
      ALTER TABLE pub_streams ADD COLUMN replay_seconds integer;
      ALTER TABLE pub_streams ADD COLUMN replay_rule text;
      ALTER TABLE pub_streams ADD COLUMN replay_until timestamptz;
      ALTER TABLE pub_streams ADD COLUMN replay_attempts integer NOT NULL DEFAULT 0;
      CREATE INDEX pub_streams_replay ON pub_streams (replay_status) WHERE replay_status IS NOT NULL;
    `,
  },
  {
    // No voice notes anywhere in YuhShi (owner, 2026-12-18: "Voice note should be removed completely from the whole
    // system"). Any recorded so far are taken away with the turn or comment slot that held them; sound files, photos and
    // videos stay. Every media item now says what it is.
    id: '066_no_voice_notes',
    sql: `
      UPDATE exchange_turns SET media_id = NULL WHERE media_id IN (SELECT id FROM media_items WHERE kind = 'voice');
      UPDATE video_comments SET attachment_kind = NULL, attachment_id = NULL WHERE attachment_kind = 'voice';
      UPDATE media_items SET deleted_at = now() WHERE kind = 'voice' AND deleted_at IS NULL;
      ALTER TABLE media_items ALTER COLUMN kind DROP DEFAULT;
      ALTER TABLE media_items ADD CONSTRAINT media_items_kind CHECK (kind IN ('audio', 'video', 'voice'));
    `,
  },
  {
    // Link previews (owner, 2026-12-18; registers/link-previews.v1.json): one card per pasted address, read by YuhShi's
    // server and kept a week. Nothing about who pasted or looked at it.
    id: '067_link_previews',
    sql: `
      CREATE TABLE link_previews (
        id text PRIMARY KEY,
        url text NOT NULL,
        status text NOT NULL CHECK (status IN ('ok', 'none', 'blocked')),
        title text,
        description text,
        site text,
        image_key text,
        image_sizes text,
        image_width integer,
        image_height integer,
        fetched_at timestamptz NOT NULL,
        rule text
      );
    `,
  },
  {
    // NEW UPDATE (owner, 2026-12-18): a video cut from a call carries where it came from (the call's kind, its
    // countries and its drop), so its label can say so and a tap on it plays more of that kind. Empty for every other
    // video; YuhCut fills it when it is built (open build list B8).
    id: '068_video_source',
    sql: `
      ALTER TABLE video_posts ADD COLUMN source jsonb;
      CREATE INDEX video_posts_source_kind ON video_posts ((source->>'kind')) WHERE source IS NOT NULL;
    `,
  },
  {
    // Long videos sent in pieces (YuhSagas up to 2 GB, NEW UPDATE 2026-12-18): each piece is kept until the whole
    // video is put together and checked, then removed; unfinished pieces go after a day. A thumbnail chosen in
    // YuhStudio (an own photo or a frame) is kept beside the video.
    id: '069_video_pieces_and_thumbnails',
    sql: `
      CREATE TABLE video_upload_pieces (
        set_id text NOT NULL,
        owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        format text NOT NULL,
        n integer NOT NULL,
        storage_key text NOT NULL,
        bytes bigint NOT NULL,
        created_at timestamptz NOT NULL,
        PRIMARY KEY (owner_id, set_id, n)
      );
      CREATE INDEX video_upload_pieces_created ON video_upload_pieces (created_at);
      ALTER TABLE video_posts ADD COLUMN thumbnail jsonb;
    `,
  },
  {
    // YuhLive cards show the live picture (owner, 2026-12-19: YuhHome filled like the agreed design): the host's app
    // sends a still of its own camera while a YuhPub or YuhEvent is live, checked like every picture and kept only
    // while it is the newest; a YuhEvent can carry a cover chosen by its host (kept the same way, by the event's id).
    id: '070_live_pictures_and_event_covers',
    sql: `
      ALTER TABLE profile_photos ADD COLUMN live_id text;
      CREATE INDEX profile_photos_live ON profile_photos (live_id, created_at) WHERE live_id IS NOT NULL;
      ALTER TABLE video_posts ADD COLUMN signed boolean NOT NULL DEFAULT false;
      CREATE INDEX video_posts_owner_posted ON video_posts (owner_id, posted_at) WHERE status = 'posted';
    `,
  },
  {
    // The YuhYarn player (owner, 2026-12-23): a place the creator chooses to share, replying with a YuhYarn (only
    // where the creator allows it), pausing one person's YuhYarns, and collections kept on a Profile past 24 hours.
    id: '071_yarn_player',
    sql: `
      ALTER TABLE video_posts ADD COLUMN place text;
      ALTER TABLE video_posts ADD COLUMN reply_yarn boolean NOT NULL DEFAULT false;
      ALTER TABLE video_posts ADD COLUMN reply_to text;
      CREATE TABLE yarn_pauses (
        user_id text NOT NULL REFERENCES users (id),
        creator_id text NOT NULL REFERENCES users (id),
        at timestamptz NOT NULL,
        PRIMARY KEY (user_id, creator_id)
      );
      CREATE TABLE yarn_collections (
        id text PRIMARY KEY,
        owner_id text NOT NULL REFERENCES users (id),
        name text NOT NULL,
        created_at timestamptz NOT NULL,
        deleted_at timestamptz
      );
      CREATE INDEX yarn_collections_owner ON yarn_collections (owner_id) WHERE deleted_at IS NULL;
      CREATE TABLE yarn_collection_items (
        collection_id text NOT NULL REFERENCES yarn_collections (id),
        video_id text NOT NULL REFERENCES video_posts (id),
        added_at timestamptz NOT NULL,
        PRIMARY KEY (collection_id, video_id)
      );
    `,
  },
  {
    // Message signs in YuhSpace chat ("Read by", owner approved 2026-12-23): when each member last had a channel open.
    // Only told to a message's own writer, and only for people who share Read (chat_sign_settings).
    id: '072_space_chat_seen',
    sql: `
      CREATE TABLE yuh_space_channel_seen (
        channel_id text        NOT NULL REFERENCES yuh_space_channels (id),
        user_id    text        NOT NULL REFERENCES users (id),
        seen_at    timestamptz NOT NULL,
        PRIMARY KEY (channel_id, user_id)
      );
    `,
  },
  // Each build session's own changes, after the shared ones.
  ...m1Migrations,
  ...m2Migrations,
  ...m3Migrations,
  ...m4Migrations,
  ...m5Migrations,
  // M's own, after everything it reads.
  {
    id: 'm_001_yuhcheck',
    sql: `
      -- YuhCheck (owner, 2026-12-24; registers/yuhcheck.v1.json). What it said about an address, kept a day by the
      -- address's fingerprint: never who asked or opened it.
      CREATE TABLE check_links (
        id        text        PRIMARY KEY,
        result    text        NOT NULL CHECK (result IN ('checked', 'unknown', 'blocked')),
        because   text,
        notes     text[]      NOT NULL DEFAULT '{}',
        goes_to   text,
        at        timestamptz NOT NULL
      );
      CREATE INDEX check_links_at ON check_links (at);
      -- Sites YuhShi's safety team knows. Blocking needs one person; trusting a site, or undoing a block, a second one.
      CREATE TABLE check_sites (
        host      text        PRIMARY KEY,
        verdict   text        CHECK (verdict IN ('blocked', 'trusted')),
        why       text        NOT NULL,
        by_id     text        NOT NULL REFERENCES users (id),
        at        timestamptz NOT NULL,
        ask       text        CHECK (ask IN ('trusted', 'off')),
        ask_why   text,
        ask_by    text        REFERENCES users (id),
        ask_at    timestamptz
      );
      -- What staff did about a site. Never changed or removed.
      CREATE TABLE check_site_steps (
        id        bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        host      text        NOT NULL,
        did       text        NOT NULL,
        why       text        NOT NULL,
        by_id     text        NOT NULL REFERENCES users (id),
        at        timestamptz NOT NULL
      );
      -- Sites people reported, each person once for a site, until staff have looked.
      CREATE TABLE check_site_reports (
        host      text        NOT NULL,
        user_id   text        NOT NULL REFERENCES users (id),
        url       text        NOT NULL,
        at        timestamptz NOT NULL,
        done_at   timestamptz,
        PRIMARY KEY (host, user_id)
      );
      CREATE INDEX check_site_reports_user ON check_site_reports (user_id, at);
      -- A file someone checked themselves: what the check said, for a day. The file and its name are never kept.
      CREATE TABLE check_files (
        id        text        PRIMARY KEY,
        user_id   text        NOT NULL REFERENCES users (id),
        state     text        NOT NULL CHECK (state IN ('waiting', 'clean', 'harmful', 'unsure')),
        ref       text,
        at        timestamptz NOT NULL
      );
      CREATE INDEX check_files_user ON check_files (user_id, at);
    `,
  },
  {
    id: 'm_002_status',
    sql: `
      -- yuhshi.com/status (registers/status.v1.json): what YuhShi's clock sees each minute, and what a person wrote. Nothing about people.
      CREATE TABLE status_now (part text PRIMARY KEY, state text NOT NULL, since timestamptz NOT NULL, fails int NOT NULL DEFAULT 0, passes int NOT NULL DEFAULT 0, seen_at timestamptz NOT NULL);
      CREATE TABLE status_past (part text NOT NULL, from_at timestamptz NOT NULL, to_at timestamptz NOT NULL, PRIMARY KEY (part, from_at));
      CREATE TABLE status_notes (id text PRIMARY KEY, parts text[] NOT NULL, state text NOT NULL, words jsonb NOT NULL, opened_at timestamptz NOT NULL, ended_at timestamptz, by_id text NOT NULL REFERENCES users(id));
      CREATE INDEX status_notes_open ON status_notes (ended_at, opened_at);
    `,
  },
  {
    id: 'm_003_search_told',
    sql: `
      -- The public pages search engines were told about (registers/addresses.v1.json searchNews). Nothing about people.
      CREATE TABLE search_told (url text PRIMARY KEY, changed text NOT NULL);
    `,
  },
  {
    id: 'm_004_passport',
    sql: `
      -- YuhPassport (registers/passport.v1.json): the Fusion Moment of every finished YuhShi, a person's own words about a place, and their cover.
      CREATE TABLE keepsakes (id text PRIMARY KEY REFERENCES exchanges (id), a_id text NOT NULL REFERENCES users (id), b_id text NOT NULL REFERENCES users (id), a_hue smallint, b_hue smallint, a_country text, b_country text, made_at timestamptz NOT NULL, word text, word_by text, a_yes boolean NOT NULL DEFAULT false, b_yes boolean NOT NULL DEFAULT false);
      CREATE INDEX keepsakes_a ON keepsakes (a_id, made_at);
      CREATE INDEX keepsakes_b ON keepsakes (b_id, made_at);
      -- YuhShis finished before today keep theirs too.
      INSERT INTO keepsakes (id, a_id, b_id, a_country, b_country, made_at) SELECT x.id, x.asker_id, x.partner_id, a.country, b.country, coalesce(x.completed_at, x.created_at) FROM exchanges x JOIN users a ON a.id = x.asker_id JOIN users b ON b.id = x.partner_id WHERE x.status = 'completed';
      CREATE TABLE passport_memories (user_id text NOT NULL REFERENCES users (id), country text NOT NULL, words text NOT NULL, at timestamptz NOT NULL, PRIMARY KEY (user_id, country));
      CREATE TABLE passport_covers (user_id text PRIMARY KEY REFERENCES users (id), cover text NOT NULL);
    `,
  },
  {
    id: 'm_005_meeting',
    sql: `
      -- First meetings (registers/meeting.v1.json): each person's yes to video in one YuhShi, private comfort choices, and who at YuhShi read a new people's YuhShi.
      CREATE TABLE exchange_video_yes (exchange_id text NOT NULL REFERENCES exchanges (id), user_id text NOT NULL REFERENCES users (id), at timestamptz NOT NULL, PRIMARY KEY (exchange_id, user_id));
      ALTER TABLE users ADD COLUMN comfort jsonb;
      ALTER TABLE exchanges ADD COLUMN first_meeting boolean NOT NULL DEFAULT false;
      CREATE INDEX exchanges_first_meeting ON exchanges (matched_at) WHERE first_meeting;
      CREATE TABLE exchange_reads (id text PRIMARY KEY, exchange_id text NOT NULL REFERENCES exchanges (id), staff_id text NOT NULL, turns int NOT NULL, result text NOT NULL, at timestamptz NOT NULL);
      CREATE INDEX exchange_reads_one ON exchange_reads (exchange_id, at);
      -- How much skin a posted video shows, 0 to 1, for people who chose to leave such videos out. Null: not known.
      ALTER TABLE video_posts ADD COLUMN skin real;
    `,
  },
  {
    id: 'm_006_search_everything',
    sql: `
      -- One search for everything (owner's list, 2026-12-25): the words of what each service offers, read like people's and videos'.
      ALTER TABLE search_terms DROP CONSTRAINT search_terms_kind_check;
      CREATE FUNCTION search_course() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO search_waiting VALUES ('course', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END) ON CONFLICT DO NOTHING;
        RETURN NULL;
      END $$;
      CREATE TRIGGER search_courses AFTER INSERT OR DELETE OR UPDATE OF title, about, status, deleted_at ON learn_courses FOR EACH ROW EXECUTE FUNCTION search_course();
      INSERT INTO search_waiting SELECT 'course', id FROM learn_courses ON CONFLICT DO NOTHING;
      CREATE FUNCTION search_event() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO search_waiting VALUES ('event', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END) ON CONFLICT DO NOTHING;
        RETURN NULL;
      END $$;
      CREATE TRIGGER search_events AFTER INSERT OR DELETE OR UPDATE OF title, topic, cancelled_at, ended_at ON yuh_events FOR EACH ROW EXECUTE FUNCTION search_event();
      INSERT INTO search_waiting SELECT 'event', id FROM yuh_events ON CONFLICT DO NOTHING;
      CREATE FUNCTION search_experience() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO search_waiting VALUES ('experience', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END) ON CONFLICT DO NOTHING;
        RETURN NULL;
      END $$;
      CREATE TRIGGER search_experiences AFTER INSERT OR DELETE OR UPDATE OF title, closed_at ON explore_experiences FOR EACH ROW EXECUTE FUNCTION search_experience();
      INSERT INTO search_waiting SELECT 'experience', id FROM explore_experiences ON CONFLICT DO NOTHING;
      CREATE FUNCTION search_item() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO search_waiting VALUES ('item', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END) ON CONFLICT DO NOTHING;
        RETURN NULL;
      END $$;
      CREATE TRIGGER search_items AFTER INSERT OR DELETE OR UPDATE OF live, state ON market_listings FOR EACH ROW EXECUTE FUNCTION search_item();
      INSERT INTO search_waiting SELECT 'item', id FROM market_listings ON CONFLICT DO NOTHING;
      CREATE FUNCTION search_service() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO search_waiting VALUES ('service', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END) ON CONFLICT DO NOTHING;
        RETURN NULL;
      END $$;
      CREATE TRIGGER search_services AFTER INSERT OR DELETE OR UPDATE OF live, state ON work_services FOR EACH ROW EXECUTE FUNCTION search_service();
      INSERT INTO search_waiting SELECT 'service', id FROM work_services ON CONFLICT DO NOTHING;
      CREATE FUNCTION search_shop() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO search_waiting VALUES ('shop', CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END) ON CONFLICT DO NOTHING;
        RETURN NULL;
      END $$;
      CREATE TRIGGER search_shops AFTER INSERT OR DELETE OR UPDATE OF live ON shops FOR EACH ROW EXECUTE FUNCTION search_shop();
      INSERT INTO search_waiting SELECT 'shop', user_id FROM shops ON CONFLICT DO NOTHING;
      CREATE FUNCTION search_space() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO search_waiting VALUES ('space', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END) ON CONFLICT DO NOTHING;
        RETURN NULL;
      END $$;
      CREATE TRIGGER search_spaces AFTER INSERT OR DELETE OR UPDATE OF name, access, deleted_at ON yuh_spaces FOR EACH ROW EXECUTE FUNCTION search_space();
      INSERT INTO search_waiting SELECT 'space', id FROM yuh_spaces ON CONFLICT DO NOTHING;
    `,
  },
  {
    id: 'm_007_time_capsule',
    sql: `
      -- Time Capsule (registers/exchanges.v1.json capsule): a YuhShi with a friend that opens a year later.
      ALTER TABLE exchanges ADD COLUMN capsule boolean NOT NULL DEFAULT false;
      ALTER TABLE exchanges ADD COLUMN opens_at timestamptz;
      CREATE INDEX exchanges_sealed ON exchanges (opens_at) WHERE status = 'sealed';
    `,
  },
  {
    id: 'm_008_welcome_circle',
    sql: `
      -- Welcome Circle (registers/welcome-circle.v1.json): volunteers who welcome new people with a first YuhShi.
      CREATE TABLE welcomers (
        user_id     text        PRIMARY KEY REFERENCES users (id),
        state       text        NOT NULL,
        note        text,
        reason      text,
        asked_at    timestamptz NOT NULL,
        decided_at  timestamptz,
        cleared_at  timestamptz,
        told_at     timestamptz
      );
      CREATE TABLE welcomer_steps (
        id          text        PRIMARY KEY,
        user_id     text        NOT NULL REFERENCES users (id),
        staff_id    text        NOT NULL REFERENCES users (id),
        step        text        NOT NULL,
        reason      text,
        at          timestamptz NOT NULL
      );
      ALTER TABLE exchanges ADD COLUMN welcome boolean NOT NULL DEFAULT false;
      ALTER TABLE exchanges ADD COLUMN welcome_thanked_at timestamptz;
    `,
  },
  {
    id: 'm_009_quilt',
    sql: `
      -- World quilt (registers/quilt.v1.json): finished missions fill one shared picture, a patch each.
      CREATE TABLE quilts (
        number      integer     PRIMARY KEY,
        began_at    timestamptz NOT NULL,
        finished_at timestamptz
      );
      CREATE TABLE quilt_patches (
        quilt       integer     NOT NULL REFERENCES quilts (number),
        place       integer     NOT NULL,
        user_id     text        REFERENCES users (id),
        video_id    text        REFERENCES video_posts (id) ON DELETE SET NULL,
        mission     text        NOT NULL,
        hue         integer     NOT NULL,
        added_at    timestamptz NOT NULL,
        PRIMARY KEY (quilt, place)
      );
      CREATE UNIQUE INDEX quilt_patches_mine ON quilt_patches (quilt, user_id, mission);
      CREATE UNIQUE INDEX quilt_patches_video ON quilt_patches (video_id);
    `,
  },
  {
    id: 'm_010_voices',
    sql: `
      -- One word, fifty voices (registers/voices.v1.json): one word in up to fifty languages, played from the videos themselves.
      CREATE TABLE voice_clips (
        word        text        NOT NULL,
        lang        text        NOT NULL,
        video_id    text        NOT NULL UNIQUE REFERENCES video_posts (id) ON DELETE CASCADE,
        user_id     text        NOT NULL REFERENCES users (id),
        added_at    timestamptz NOT NULL,
        PRIMARY KEY (word, lang)
      );
    `,
  },
  {
    id: 'm_011_world_days',
    sql: `
      -- Days the world shares (registers/world-days.v1.json): two cities paired for a day, and who heard that their country opened.
      CREATE TABLE twin_days (
        id          text        PRIMARY KEY,
        a_city      text        NOT NULL,
        a_country   text        NOT NULL,
        b_city      text        NOT NULL,
        b_country   text        NOT NULL,
        day         date        NOT NULL,
        state       text        NOT NULL,
        made_by     text        NOT NULL REFERENCES users (id),
        made_at     timestamptz NOT NULL,
        decided_by  text        REFERENCES users (id),
        decided_at  timestamptz
      );
      CREATE INDEX twin_days_day ON twin_days (day) WHERE state = 'approved';
      CREATE TABLE opening_told (
        user_id     text        NOT NULL REFERENCES users (id),
        country     text        NOT NULL,
        at          timestamptz NOT NULL,
        PRIMARY KEY (user_id, country)
      );
      ALTER TABLE exchanges ADD COLUMN twin text;
    `,
  },
  {
    id: 'm_012_stamp_hidden',
    sql: `
      -- What an artist hid in their stamp for YuhPassport, in their own words (Master Blueprint C6); empty for lenses and for stamps without one.
      ALTER TABLE culture_lenses ADD COLUMN hidden_detail text;
    `,
  },
  {
    id: 'm_013_maintenance',
    sql: `
      -- YuhShi closed for maintenance (registers/maintenance.v1.json): at most one that hasn't ended, and what staff did with it. Nothing about members.
      CREATE TABLE maintenance (id text PRIMARY KEY, scope text NOT NULL, reason text NOT NULL, words text, starts_at timestamptz NOT NULL, back_at timestamptz, ended_at timestamptz, door text NOT NULL, by_id text NOT NULL REFERENCES users (id), ended_by text REFERENCES users (id));
      CREATE UNIQUE INDEX maintenance_one ON maintenance ((true)) WHERE ended_at IS NULL;
      CREATE TABLE maintenance_steps (id text PRIMARY KEY, maintenance_id text NOT NULL REFERENCES maintenance (id), by_id text NOT NULL REFERENCES users (id), did text NOT NULL, note text, at timestamptz NOT NULL, n bigserial);
      CREATE INDEX maintenance_steps_at ON maintenance_steps (at);
    `,
  },
  {
    id: 'm_014_transparency',
    // Twice a year on yuhshi.com/transparency (registers/transparency.v1.json): totals of a day, never who, and the reports.
    sql: `
      CREATE TABLE safety_days (day date NOT NULL, what text NOT NULL, line text NOT NULL, n integer NOT NULL CHECK (n > 0), PRIMARY KEY (day, what, line));
      CREATE TABLE safety_days_done (day date PRIMARY KEY);
      CREATE TABLE transparency_reports (
        half       text        PRIMARY KEY,
        figures    jsonb       NOT NULL,
        words      text        NOT NULL DEFAULT '',
        why        text        NOT NULL DEFAULT '',
        state      text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'review', 'approved')),
        writers    text[]      NOT NULL DEFAULT '{}',
        sent_by    text,
        live       jsonb,
        shown_at   timestamptz,
        changed_at timestamptz,
        updated_at timestamptz NOT NULL
      );
      CREATE TABLE transparency_steps (n bigserial PRIMARY KEY, half text NOT NULL REFERENCES transparency_reports (half), did text NOT NULL, note text, by_id text REFERENCES users (id), at timestamptz NOT NULL);
    `,
  },
  {
    id: 'm_015_exhibitions',
    // Exhibitions: works from portfolios, put together by one person (registers/exhibitions.v1.json).
    sql: `
      CREATE TABLE exhibitions (
        id         text        PRIMARY KEY,
        owner_id   text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        title      text        NOT NULL DEFAULT '',
        about      text        NOT NULL DEFAULT '',
        opens      date        NOT NULL,
        closes     date,
        on_site    boolean     NOT NULL DEFAULT false,
        state      text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'waiting', 'approved', 'returned')),
        -- What visitors see: the last approved words, days and works.
        live       jsonb,
        reason     text,
        note       text,
        decided_at timestamptz,
        sent_at    timestamptz,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL
      );
      CREATE INDEX exhibitions_owner ON exhibitions (owner_id);
      CREATE INDEX exhibitions_live ON exhibitions (opens) WHERE live IS NOT NULL;
      CREATE TABLE exhibition_works (
        exhibition_id text        NOT NULL REFERENCES exhibitions (id) ON DELETE CASCADE,
        piece_id      text        NOT NULL REFERENCES portfolio_pieces (id) ON DELETE CASCADE,
        maker_id      text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        label         text        NOT NULL DEFAULT '',
        place         integer     NOT NULL,
        answer        text        NOT NULL CHECK (answer IN ('waiting', 'yes', 'no')),
        -- The maker's yes covers yuhshi.com too.
        site_ok       boolean     NOT NULL DEFAULT false,
        asked_at      timestamptz NOT NULL,
        PRIMARY KEY (exhibition_id, piece_id)
      );
      CREATE INDEX exhibition_works_maker ON exhibition_works (maker_id);
      CREATE INDEX exhibition_works_piece ON exhibition_works (piece_id);
      CREATE TABLE exhibition_steps (n bigserial PRIMARY KEY, exhibition_id text NOT NULL, did text NOT NULL, reason text, note text, by_id text REFERENCES users (id), at timestamptz NOT NULL);
    `,
  },  {
    id: 'm_016_culture_art',
    // Culture gifts and patterns beside lenses and stamps (registers/lenses.v1.json culture.kinds): a pattern's drawn line.
    sql: `ALTER TABLE culture_lenses ADD COLUMN pattern text;`,
  },  {
    id: 'm_017_video_stream',
    // A posted video's sizes and sounds in pieces (registers/video.v1.json stream), and which other sizes players would have used.
    sql: `
      ALTER TABLE video_posts ADD COLUMN stream jsonb, ADD COLUMN stream_tries int NOT NULL DEFAULT 0, ADD COLUMN stream_next timestamptz,
        ADD COLUMN stream_asked jsonb NOT NULL DEFAULT '{}', ADD COLUMN stream_more text[] NOT NULL DEFAULT '{}';
      CREATE INDEX video_posts_stream ON video_posts (posted_at DESC) WHERE status = 'posted' AND stream IS NULL;
    `,
  },


  ...noticeMigrations,
];

export async function migrate(db: Db): Promise<string[]> {
  return (await db.startAs?.(migrateAll)) ?? migrateAll(db);
}

async function migrateAll(db: Db): Promise<string[]> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await db.query<{ id: string }>('SELECT id FROM schema_migrations')).map((r) => r.id));
  const applied: string[] = [];
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await db.transaction(async (tx) => {
      for (const statement of splitSql(m.sql)) await tx.query(statement);
      await tx.query('INSERT INTO schema_migrations (id) VALUES ($1)', [m.id]);
    });
    applied.push(m.id);
  }
  return applied;
}

/** Splits a migration into statements, keeping $$ function bodies whole. */
function splitSql(sql: string): string[] {
  const out: string[] = [];
  let current = '';
  let inBody = false;
  for (const line of sql.split('\n')) {
    if (line.trim().startsWith('--')) continue;
    if ((line.match(/\$\$/g) ?? []).length % 2 === 1) inBody = !inBody;
    current += line + '\n';
    if (!inBody && line.trim().endsWith(';')) {
      out.push(current.trim());
      current = '';
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}
