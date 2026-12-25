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
    // Delete my account and Download my data (registers/leave.v1.json; owner approved, 2026-12-23).
    id: 'm1_005_leaving',
    sql: `
      CREATE TABLE account_leaving (
        user_id text PRIMARY KEY REFERENCES users (id),
        asked_at timestamptz NOT NULL,
        delete_at timestamptz NOT NULL,
        gone_at timestamptz,
        lang text NOT NULL,
        -- What was hidden, to be put back if the person returns; only the names are left once they are gone.
        parked jsonb NOT NULL
      );
      CREATE INDEX account_leaving_due ON account_leaving (delete_at) WHERE gone_at IS NULL;
      -- Who they kept up with, and who kept up with them, until they are back or gone: nobody lists an account that is leaving.
      CREATE TABLE account_keep_up (leaver text NOT NULL, user_id text NOT NULL, creator_id text NOT NULL, at timestamptz NOT NULL, PRIMARY KEY (user_id, creator_id));
      CREATE INDEX account_keep_up_leaver ON account_keep_up (leaver);
      -- Beside payment records, for as long as the law asks: name, email and country, sealed.
      CREATE TABLE account_kept (user_id text PRIMARY KEY REFERENCES users (id), sealed text NOT NULL, gone_at timestamptz NOT NULL);
      -- Fingerprints of a banned person's email and phone; never the address itself.
      CREATE TABLE account_bars (hash text PRIMARY KEY, until timestamptz NOT NULL);
      CREATE TABLE account_files (key text PRIMARY KEY);
      -- Why people leave, only as a total for each month: never who.
      CREATE TABLE account_reasons (month text NOT NULL, reason text NOT NULL, people int NOT NULL, PRIMARY KEY (month, reason));
      CREATE TABLE account_downloads (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users (id),
        status text NOT NULL CHECK (status IN ('waiting', 'making', 'ready')),
        lang text NOT NULL,
        asked_at timestamptz NOT NULL,
        taken_at timestamptz,
        ready_at timestamptz,
        until timestamptz,
        parts jsonb NOT NULL,
        link_hash text,
        link_part int,
        link_until timestamptz
      );
      CREATE INDEX account_downloads_user ON account_downloads (user_id, asked_at);
    `,
  },
  {
    // YuhSupport and live help (registers/support.v1.json).
    id: 'm1_006_support',
    sql: `
      CREATE TABLE support_cases (
        id text PRIMARY KEY,
        number text NOT NULL UNIQUE,
        -- Empty for someone who can't sign in: they come back with the private link (open_key), and may leave an email.
        user_id text REFERENCES users (id),
        open_key text UNIQUE,
        email text,
        topic text NOT NULL,
        lang text NOT NULL,
        details jsonb NOT NULL,
        urgent boolean NOT NULL,
        state text NOT NULL CHECK (state IN ('open', 'answered', 'closed')),
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        closed_at timestamptz,
        stars int CHECK (stars BETWEEN 1 AND 5),
        mailed_at timestamptz,
        CHECK ((user_id IS NULL) = (open_key IS NOT NULL))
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
      CREATE TABLE support_looks (staff_id text NOT NULL REFERENCES users (id), case_id text NOT NULL REFERENCES support_cases (id) ON DELETE CASCADE, what text NOT NULL CHECK (what IN ('case', 'cart')), at timestamptz NOT NULL);
      CREATE INDEX support_looks_case ON support_looks (case_id, at);
    `,
  },
  {
    // Search for people and videos: the start of every word of a name or title, so finding is quick at any size. The
    // database notes by itself whose words changed; the server folds them (accents, case) the way `findMatches` does.
    id: 'm1_007_search',
    sql: `
      CREATE TABLE search_terms (kind text NOT NULL CHECK (kind IN ('person', 'video')), id text NOT NULL, term text NOT NULL, PRIMARY KEY (kind, id, term));
      CREATE INDEX search_terms_start ON search_terms (kind, term text_pattern_ops);
      CREATE TABLE search_waiting (kind text NOT NULL, id text NOT NULL, PRIMARY KEY (kind, id));
      CREATE FUNCTION search_person() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO search_waiting VALUES ('person', NEW.id) ON CONFLICT DO NOTHING;
        RETURN NULL;
      END $$;
      CREATE TRIGGER search_users AFTER INSERT OR UPDATE OF display_name, display_name_script ON users FOR EACH ROW EXECUTE FUNCTION search_person();
      CREATE FUNCTION search_username() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP <> 'INSERT' THEN INSERT INTO search_waiting VALUES ('person', OLD.owner_id) ON CONFLICT DO NOTHING; END IF;
        IF TG_OP <> 'DELETE' THEN INSERT INTO search_waiting VALUES ('person', NEW.owner_id) ON CONFLICT DO NOTHING; END IF;
        RETURN NULL;
      END $$;
      CREATE TRIGGER search_usernames AFTER INSERT OR UPDATE OR DELETE ON usernames FOR EACH ROW EXECUTE FUNCTION search_username();
      CREATE FUNCTION search_video() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO search_waiting VALUES ('video', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END) ON CONFLICT DO NOTHING;
        RETURN NULL;
      END $$;
      CREATE TRIGGER search_videos AFTER INSERT OR DELETE OR UPDATE OF title, topic, hashtags, status ON video_posts FOR EACH ROW EXECUTE FUNCTION search_video();
      CREATE FUNCTION search_video_words() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO search_waiting VALUES ('video', CASE WHEN TG_OP = 'DELETE' THEN OLD.video_id ELSE NEW.video_id END) ON CONFLICT DO NOTHING;
        RETURN NULL;
      END $$;
      CREATE TRIGGER search_translations AFTER INSERT OR UPDATE OR DELETE ON video_translations FOR EACH ROW EXECUTE FUNCTION search_video_words();
      INSERT INTO search_waiting SELECT 'person', id FROM users ON CONFLICT DO NOTHING;
      INSERT INTO search_waiting SELECT 'video', id FROM video_posts ON CONFLICT DO NOTHING;
    `,
  },
  {
    // Alerts while YuhShi is closed, quiet hours and Keep up round-ups (registers/push.v1.json).
    id: 'm1_008_push',
    sql: `
      CREATE TABLE push_devices (
        id         text        PRIMARY KEY,
        user_id    text        NOT NULL REFERENCES users (id),
        -- Alerts end with the sign-in they were switched on in.
        session_id text        NOT NULL,
        kind       text        NOT NULL CHECK (kind IN ('web', 'android', 'ios')),
        -- The browser's push address or the phone's token: one device, one row.
        address    text        NOT NULL UNIQUE,
        p256dh     text,
        auth       text,
        lang       text        NOT NULL,
        at         timestamptz NOT NULL
      );
      CREATE INDEX push_devices_user ON push_devices (user_id);
      -- People can find me by name (owner, 2026-12-24): off means only by the whole @username.
      ALTER TABLE users ADD COLUMN findable boolean NOT NULL DEFAULT true;
      ALTER TABLE users ADD COLUMN push_prefs jsonb NOT NULL DEFAULT '{}';
      -- The person's own clock, from their newest device, and when they last opened YuhShi.
      ALTER TABLE users ADD COLUMN push_zone text;
      ALTER TABLE users ADD COLUMN push_seen_at timestamptz;
      ALTER TABLE users ADD COLUMN push_round_up_at timestamptz;
      -- Notices already there never ring; each new one waits to be sent once.
      ALTER TABLE notifications ADD COLUMN push text NOT NULL DEFAULT 'none' CHECK (push IN ('none', 'wait', 'sent'));
      ALTER TABLE notifications ALTER COLUMN push SET DEFAULT 'wait';
      CREATE INDEX notifications_push ON notifications (at) WHERE push = 'wait';
      CREATE TABLE push_news (id int PRIMARY KEY CHECK (id = 1), at timestamptz NOT NULL);
    `,
  },
  {
    // Every email YuhShi sends (registers/emails.v1.json, Master Blueprint L39).
    id: 'm1_009_emails',
    sql: `
      ALTER TABLE users ADD COLUMN email_prefs jsonb NOT NULL DEFAULT '{}';
      -- In the unsubscribe links: switches off a choice without signing in, and does nothing else.
      ALTER TABLE users ADD COLUMN email_key text UNIQUE;
      -- The language of the app the person last opened.
      ALTER TABLE users ADD COLUMN email_lang text;
      ALTER TABLE users ADD COLUMN email_summary_at timestamptz;
      CREATE TABLE post_log (
        id       text        PRIMARY KEY,
        user_id  text        REFERENCES users (id),
        kind     text        NOT NULL,
        -- What it is about; one email for each, however often the clock looks.
        key      text        NOT NULL,
        lang     text        NOT NULL,
        content  jsonb       NOT NULL,
        state    text        NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'sent', 'left-out')),
        why      text,
        tries    int         NOT NULL DEFAULT 0,
        at       timestamptz NOT NULL,
        next_at  timestamptz NOT NULL,
        sent_at  timestamptz,
        UNIQUE (kind, key)
      );
      CREATE INDEX post_log_waiting ON post_log (next_at) WHERE state = 'waiting';
      CREATE INDEX post_log_user ON post_log (user_id, at DESC);
      CREATE TABLE post_since (kind text PRIMARY KEY, at timestamptz NOT NULL);
      CREATE TABLE post_paused (kind text PRIMARY KEY, staff_id text NOT NULL REFERENCES users (id), at timestamptz NOT NULL);
      -- Addresses that bounced or called an email junk: a fingerprint, never the address.
      CREATE TABLE post_stopped (hash text PRIMARY KEY, why text NOT NULL CHECK (why IN ('bounced', 'complaint')), kind text, country text, at timestamptz NOT NULL);
    `,
  },
  {
    // Buttons on alerts, "Remind me in 1 hour" and "Why did I get this?" (registers/push.v1.json actions).
    id: 'm1_010_alert_buttons',
    sql: `
      ALTER TABLE notifications ADD COLUMN remind_at timestamptz;
      -- It came back because the person asked: it never holds back something new from the same person.
      ALTER TABLE notifications ADD COLUMN reminded boolean NOT NULL DEFAULT false;
      -- Which Keep up setting sent it; only its own reader ever sees this.
      ALTER TABLE notifications ADD COLUMN why jsonb;
      CREATE INDEX notifications_remind ON notifications (remind_at) WHERE remind_at IS NOT NULL;
    `,
  },
  {
    // Every Keep up in one place (Keep up settings, improvements 7, 9 and 12).
    id: 'm1_011_keep_ups',
    sql: `
      -- Data Saver on the device used last, so round-ups can take the place of alerts for those who chose that.
      ALTER TABLE users ADD COLUMN push_saver boolean NOT NULL DEFAULT false;
      -- "Make it quieter?": who was suggested last and when, so it comes once a month at most.
      ALTER TABLE users ADD COLUMN push_quieter jsonb;
      -- The one Live a week its host marked as important.
      ALTER TABLE pub_streams ADD COLUMN important boolean NOT NULL DEFAULT false;
      -- When a list became public, noted by the database itself, so whoever keeps up can hear of it once.
      ALTER TABLE saved_lists ADD COLUMN public_at timestamptz;
      CREATE FUNCTION saved_lists_public() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.visibility = 'public' AND (TG_OP = 'INSERT' OR OLD.visibility <> 'public') THEN NEW.public_at := COALESCE(NEW.public_at, NEW.updated_at); END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER saved_lists_public BEFORE INSERT OR UPDATE ON saved_lists FOR EACH ROW EXECUTE FUNCTION saved_lists_public();
    `,
  },
  {
    // YuhEvent alerts, "Live from {place}" and the calm week (Keep up settings, improvements 10, 24, 25 and 29).
    id: 'm1_012_event_alerts',
    sql: `
      -- Told once that a recording can be watched; events before today are not told about again.
      ALTER TABLE yuh_event_people ADD COLUMN recording_told boolean NOT NULL DEFAULT false;
      UPDATE yuh_event_people p SET recording_told = true FROM yuh_events e WHERE e.id = p.event_id AND e.starts_at < now();
      -- The YuhAtlas place a host chose to show with a Live; never found out, only chosen.
      ALTER TABLE pub_streams ADD COLUMN place text;
    `,
  },
  {
    // YuhSupport's desk (owner, 2026-12-24): one person takes a case, notes only staff see, reopening, joining two
    // cases of the same person, a case that follows an old one, and cases YuhAssist's answer solved.
    id: 'm1_013_support_desk',
    sql: `
      ALTER TABLE support_cases ADD COLUMN taken_by text REFERENCES users (id);
      ALTER TABLE support_cases ADD COLUMN taken_at timestamptz;
      ALTER TABLE support_cases ADD COLUMN merged_into text REFERENCES support_cases (id) ON DELETE SET NULL;
      ALTER TABLE support_cases ADD COLUMN follows text REFERENCES support_cases (id) ON DELETE SET NULL;
      ALTER TABLE support_cases ADD COLUMN first_answer_at timestamptz;
      ALTER TABLE support_cases ADD COLUMN solved_by text CHECK (solved_by IN ('assist'));
      CREATE INDEX support_cases_taken ON support_cases (taken_by, state) WHERE taken_by IS NOT NULL;
      CREATE TABLE support_notes (
        id text PRIMARY KEY,
        case_id text NOT NULL REFERENCES support_cases (id) ON DELETE CASCADE,
        staff_id text NOT NULL REFERENCES users (id),
        words text NOT NULL,
        at timestamptz NOT NULL
      );
      CREATE INDEX support_notes_case ON support_notes (case_id, at);
      `,
  },
  {
    // Keep up with more than people (Keep up settings, section 1). What has no time of its own (a lesson put in a
    // YuhCourse, a course that closed, a lower price) is noted by a job that remembers how it was last.
    id: 'm1_014_keep_up_things',
    sql: `
      CREATE TABLE keep_up_happenings (
        target    text        NOT NULL,
        target_id text        NOT NULL,
        kind      text        NOT NULL,
        ref       text        NOT NULL,
        at        timestamptz NOT NULL,
        was       jsonb,
        PRIMARY KEY (target, target_id, kind, ref)
      );
      CREATE INDEX keep_up_happenings_at ON keep_up_happenings (at);
      -- What is new is looked up by its time every minute.
      CREATE INDEX kin_posts_at ON kin_posts (created_at);
      CREATE INDEX yuh_space_posts_at ON yuh_space_posts (created_at);
      CREATE INDEX yuh_space_discussions_at ON yuh_space_discussions (created_at);
      CREATE INDEX yuh_space_rooms_at ON yuh_space_rooms (opened_at);
      CREATE INDEX keep_up_settings_target ON keep_up_settings (target_kind, target_id);
    `,
  },
  {
    // YuhLive Support (owner, 2026-12-24; registers/support.v1.json assigning, changes): who is here, who waits for whom,
    // and one record of every change, which the header, the lines in the chat and the desk all read.
    id: 'm1_015_support_live',
    sql: `
      CREATE TABLE support_helpers (
        staff_id    text PRIMARY KEY REFERENCES users (id),
        -- What people see: a first name or a work name. Empty: "YuhSupport".
        name        text,
        langs       text[] NOT NULL DEFAULT '{}',
        teams       text[] NOT NULL DEFAULT '{}',
        lead        boolean NOT NULL DEFAULT false,
        max_chats   int NOT NULL DEFAULT 3 CHECK (max_chats BETWEEN 1 AND 3),
        status      text NOT NULL DEFAULT 'away' CHECK (status IN ('here', 'finishing', 'break', 'away')),
        seen_at     timestamptz,
        free_since  timestamptz,
        rest_until  timestamptz,
        misses      int NOT NULL DEFAULT 0
      );
      ALTER TABLE support_cases ADD COLUMN live boolean NOT NULL DEFAULT false;
      ALTER TABLE support_cases ADD COLUMN team text;
      ALTER TABLE support_cases ADD COLUMN with_ids text[] NOT NULL DEFAULT '{}';
      ALTER TABLE support_cases ADD COLUMN avoid text[] NOT NULL DEFAULT '{}';
      ALTER TABLE support_cases ADD COLUMN raised_at timestamptz;
      ALTER TABLE support_cases ADD COLUMN seen_at timestamptz;
      ALTER TABLE support_messages ADD COLUMN by_name text;
      CREATE INDEX support_cases_live ON support_cases (taken_by) WHERE live;
      -- Someone waits for a helper, a specialist or a senior; at most one of each for a case.
      CREATE TABLE support_wants (
        case_id     text NOT NULL REFERENCES support_cases (id) ON DELETE CASCADE,
        purpose     text NOT NULL CHECK (purpose IN ('helper', 'specialist', 'senior')),
        team        text NOT NULL,
        since       timestamptz NOT NULL,
        front       boolean NOT NULL DEFAULT false,
        only_to     text REFERENCES users (id),
        from_staff  text REFERENCES users (id),
        prefer      text REFERENCES users (id),
        skipped     text[] NOT NULL DEFAULT '{}',
        skipped_at  timestamptz,
        offered_to  text REFERENCES users (id),
        offered_at  timestamptz,
        PRIMARY KEY (case_id, purpose)
      );
      CREATE TABLE support_events (
        id        text PRIMARY KEY,
        case_id   text NOT NULL REFERENCES support_cases (id) ON DELETE CASCADE,
        kind      text NOT NULL,
        name      text,
        to_name   text,
        team      text,
        staff_id  text REFERENCES users (id),
        at        timestamptz NOT NULL
      );
      CREATE INDEX support_events_case ON support_events (case_id, at, id);
      -- A fault YuhShi knows about, shown to everyone waiting about that topic.
      CREATE TABLE support_known (topic text PRIMARY KEY, staff_id text NOT NULL REFERENCES users (id), at timestamptz NOT NULL);
    `,
  },
  {
    // Tickets go by service and area (owner, 2026-12-25; registers/support.v1.json routing). `about` in support_known is
    // a topic, as before, or a service and an area ("yuhmarket/refund").
    id: 'm1_016_support_routing',
    sql: `
      ALTER TABLE support_cases ADD COLUMN service text;
      ALTER TABLE support_cases ADD COLUMN area text;
      ALTER TABLE support_cases ADD COLUMN fast boolean NOT NULL DEFAULT false;
      -- The order, payment or event the person chose to add: its kind, id, title, number and state then.
      ALTER TABLE support_cases ADD COLUMN item jsonb;
      CREATE INDEX support_cases_about ON support_cases (service, area, created_at) WHERE service IS NOT NULL;
      -- What a helper knows besides their teams: services, and countries by their code.
      ALTER TABLE support_helpers ADD COLUMN services text[] NOT NULL DEFAULT '{}';
      ALTER TABLE support_helpers ADD COLUMN places text[] NOT NULL DEFAULT '{}';
      -- Where a lead sends an area, in place of where the register starts it.
      CREATE TABLE support_routes (
        service   text NOT NULL,
        area      text NOT NULL,
        team      text NOT NULL,
        backup    text,
        staff_id  text NOT NULL REFERENCES users (id),
        at        timestamptz NOT NULL,
        PRIMARY KEY (service, area)
      );
    `,
  },
  {
    // YuhLetter's edition about YuhShi Day (registers/letter.v1.json dayEdition): one a year, made by itself.
    id: 'm1_017_day_letter',
    sql: `
      ALTER TABLE letter_issues ADD COLUMN day_year int;
      CREATE UNIQUE INDEX letter_issues_day ON letter_issues (day_year) WHERE day_year IS NOT NULL;
    `,
  },
];
