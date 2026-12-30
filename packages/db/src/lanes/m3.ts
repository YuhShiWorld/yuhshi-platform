/**
 * Database changes of build session M3 (YuhMarket, YuhStore and YuhWork). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.
 * Ids: 'm3_001_what_it_does', 'm3_002_…', in order. A change here may use tables from ../migrations.ts, never
 * another session's. Never edit one that has been merged: add a new one.
 */
export const m3Migrations: Array<{ id: string; sql: string }> = [
  {
    id: 'm3_001_market',
    sql: `
      -- People who sell (L18): the rules they read, and the checks before their first order. Only results are kept,
      -- never documents; two different staff members approve.
      CREATE TABLE market_sellers (
        user_id        text        PRIMARY KEY REFERENCES users (id),
        rules_at       timestamptz,
        asked_at       timestamptz,
        identity_at    timestamptz,
        payout_at      timestamptz,
        first_by       text        REFERENCES users (id),
        approved_by    text        REFERENCES users (id),
        approved_at    timestamptz,
        paused_at      timestamptz,
        paused_reason  text
      );
      -- A YuhMarket item. The columns are the seller's working copy; "live" is what people see, copied from it each time
      -- a staff member approves, so an edit waiting for its check never changes what is on sale.
      CREATE TABLE market_listings (
        id             text        PRIMARY KEY,
        owner_id       text        NOT NULL REFERENCES users (id),
        code           text        NOT NULL UNIQUE,
        category       text        NOT NULL,
        title          text        NOT NULL,
        about          text        NOT NULL DEFAULT '',
        languages      text[]      NOT NULL DEFAULT '{}',
        offline        boolean     NOT NULL DEFAULT true,
        prices         jsonb       NOT NULL DEFAULT '{}',
        sample         text,
        pictures       text[]      NOT NULL DEFAULT '{}',
        files          text[]      NOT NULL DEFAULT '{}',
        clip           text,
        culture        text        CHECK (culture IN ('mine', 'advisor')),
        culture_checked_by text    REFERENCES users (id),
        whats_new      text,
        state          text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'waiting', 'listed', 'declined', 'removed')),
        decline_reason text,
        live           jsonb,
        version        integer     NOT NULL DEFAULT 0,
        paused_at      timestamptz,
        -- Taken off by the safety team: only a new approval brings it back.
        taken_down_at  timestamptz,
        created_at     timestamptz NOT NULL,
        sent_at        timestamptz,
        listed_at      timestamptz,
        updated_at     timestamptz NOT NULL
      );
      CREATE INDEX market_listings_owner ON market_listings (owner_id, created_at);
      CREATE INDEX market_listings_live ON market_listings (listed_at) WHERE live IS NOT NULL;
      -- The files people get: the original, kept privately, served only to those who have the item.
      CREATE TABLE market_files (
        id           text        PRIMARY KEY,
        listing_id   text        NOT NULL REFERENCES market_listings (id),
        name         text        NOT NULL,
        ext          text        NOT NULL,
        bytes        bigint      NOT NULL,
        storage_key  text        NOT NULL,
        role         text        NOT NULL DEFAULT 'item' CHECK (role IN ('item', 'clip')),
        created_at   timestamptz NOT NULL
      );
      CREATE INDEX market_files_listing ON market_files (listing_id);
      -- Preview pictures and clips: a clean copy, and the same with the YuhShi mark or spoken tag (never the original).
      CREATE TABLE market_previews (
        id           text        PRIMARY KEY,
        listing_id   text        NOT NULL REFERENCES market_listings (id),
        kind         text        NOT NULL CHECK (kind IN ('picture', 'audio', 'video')),
        status       text        NOT NULL CHECK (status IN ('checking', 'shown', 'held', 'refused', 'escalated')),
        reason       text,
        storage_key  text,
        sizes        text,
        type         text        NOT NULL,
        width        integer,
        height       integer,
        seconds      real,
        created_at   timestamptz NOT NULL
      );
      CREATE INDEX market_previews_listing ON market_previews (listing_id);
      CREATE INDEX market_previews_checking ON market_previews (created_at) WHERE status = 'checking';
      CREATE TABLE market_pieces (
        owner_id     text        NOT NULL REFERENCES users (id),
        set_id       text        NOT NULL,
        n            integer     NOT NULL,
        storage_key  text        NOT NULL,
        bytes        integer     NOT NULL,
        created_at   timestamptz NOT NULL,
        PRIMARY KEY (owner_id, set_id, n)
      );
      -- What changed in each version, shown to people who have the item.
      CREATE TABLE market_changes (
        listing_id   text        NOT NULL REFERENCES market_listings (id),
        version      integer     NOT NULL,
        note         text,
        at           timestamptz NOT NULL,
        PRIMARY KEY (listing_id, version)
      );
      -- What each person has: free or bought, for good or (a monthly pack) until a date.
      CREATE TABLE market_owned (
        user_id      text        NOT NULL REFERENCES users (id),
        listing_id   text        NOT NULL REFERENCES market_listings (id),
        way          text        NOT NULL,
        order_id     text,
        at           timestamptz NOT NULL,
        until        timestamptz,
        ended_at     timestamptz,
        PRIMARY KEY (user_id, listing_id, way)
      );
      -- YuhMarket items in the same lists videos are saved to (rule 34).
      CREATE TABLE market_list_items (
        list_id      text        NOT NULL REFERENCES saved_lists (id),
        listing_id   text        NOT NULL REFERENCES market_listings (id),
        at           timestamptz NOT NULL,
        PRIMARY KEY (list_id, listing_id)
      );
    `,
  },
  {
    id: 'm3_002_orders',
    sql: `
      -- Orders (L18, registers/orders.v1.json): the number, the steps and "Received" exist only in YuhShi. The licensed
      -- payment partner holds the money; YuhShi only records what should happen to it.
      CREATE TABLE market_orders (
        id            text        PRIMARY KEY,
        number        text        NOT NULL UNIQUE,
        kind          text        NOT NULL,
        subject_id    text        NOT NULL,
        buyer_id      text        NOT NULL REFERENCES users (id),
        seller_id     text        NOT NULL REFERENCES users (id),
        title         text        NOT NULL,
        way           text        NOT NULL,
        terms         text,
        amount        integer     NOT NULL,
        currency      text        NOT NULL,
        seller_gets   integer     NOT NULL,
        payment_ref   text        NOT NULL UNIQUE,
        step          text        NOT NULL,
        review_until  timestamptz,
        problem       text,
        problem_note  text,
        problem_at    timestamptz,
        fix_by        timestamptz,
        seller_answer text,
        decided_by    text        REFERENCES users (id),
        decision      text        CHECK (decision IN ('buyer', 'seller')),
        decision_note text,
        appealed_at   timestamptz,
        appeal_note   text,
        money         text        NOT NULL DEFAULT 'held' CHECK (money IN ('held', 'release', 'released', 'refund', 'refunded')),
        created_at    timestamptz NOT NULL,
        updated_at    timestamptz NOT NULL
      );
      CREATE INDEX market_orders_buyer ON market_orders (buyer_id, created_at);
      CREATE INDEX market_orders_seller ON market_orders (seller_id, created_at);
      CREATE INDEX market_orders_review ON market_orders (review_until) WHERE step = 'delivered';
      CREATE TABLE market_order_steps (
        order_id     text        NOT NULL REFERENCES market_orders (id),
        step         text        NOT NULL,
        by_who       text        NOT NULL CHECK (by_who IN ('buyer', 'seller', 'yuhshi', 'partner')),
        at           timestamptz NOT NULL,
        PRIMARY KEY (order_id, step)
      );
    `,
  },
  {
    id: 'm3_003_store',
    sql: `
      -- YuhStore (registers/store.v1.json). People who make apps read the developer rules first; who they are is checked
      -- by the partner, as for YuhMarket sellers (market_sellers.identity_at).
      CREATE TABLE store_developers (
        user_id        text        PRIMARY KEY REFERENCES users (id),
        name           text        NOT NULL,
        rules_at       timestamptz NOT NULL,
        paused_at      timestamptz,
        paused_reason  text
      );
      -- An app. The columns are the developer's working copy; "live" is what people see and run, copied at each approval.
      CREATE TABLE store_apps (
        id             text        PRIMARY KEY,
        owner_id       text        NOT NULL REFERENCES users (id),
        code           text        NOT NULL UNIQUE,
        kind           text        NOT NULL,
        category       text        NOT NULL,
        name           text        NOT NULL,
        line           text        NOT NULL DEFAULT '',
        about          text        NOT NULL DEFAULT '',
        uses           text[]      NOT NULL DEFAULT '{}',
        keeps          text        NOT NULL DEFAULT '',
        languages      text[]      NOT NULL DEFAULT '{}',
        lite           boolean     NOT NULL DEFAULT false,
        offline        text        NOT NULL DEFAULT 'no' CHECK (offline IN ('yes', 'partly', 'no')),
        price          jsonb       NOT NULL DEFAULT '{}',
        family         boolean     NOT NULL DEFAULT false,
        address        text,
        returns        text[]      NOT NULL DEFAULT '{}',
        code_key       text,
        code_bytes     integer,
        icon           text,
        pictures       text[]      NOT NULL DEFAULT '{}',
        whats_new      text,
        state          text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'waiting', 'listed', 'declined', 'removed')),
        decline_reason text,
        checked_by     text        REFERENCES users (id),
        live           jsonb,
        version        integer     NOT NULL DEFAULT 0,
        secret_hash    text,
        picked_at      timestamptz,
        paused_at      timestamptz,
        -- Switched off by the safety team for everyone at once: only a new approval brings it back.
        off_at         timestamptz,
        off_reason     text,
        created_at     timestamptz NOT NULL,
        sent_at        timestamptz,
        listed_at      timestamptz,
        updated_at     timestamptz NOT NULL
      );
      CREATE INDEX store_apps_owner ON store_apps (owner_id, created_at);
      CREATE INDEX store_apps_live ON store_apps (listed_at) WHERE live IS NOT NULL;
      CREATE TABLE store_pictures (
        id           text        PRIMARY KEY,
        app_id       text        NOT NULL REFERENCES store_apps (id),
        status       text        NOT NULL CHECK (status IN ('checking', 'shown', 'held', 'refused', 'escalated')),
        reason       text,
        storage_key  text        NOT NULL,
        sizes        text        NOT NULL,
        width        integer     NOT NULL,
        height       integer     NOT NULL,
        created_at   timestamptz NOT NULL
      );
      CREATE INDEX store_pictures_checking ON store_pictures (created_at) WHERE status = 'checking';
      -- An app one person has: what they switched on, what they were asked about, and when they last opened it.
      CREATE TABLE store_installs (
        user_id      text        NOT NULL REFERENCES users (id),
        app_id       text        NOT NULL REFERENCES store_apps (id),
        allowed      text[]      NOT NULL DEFAULT '{}',
        asked        text[]      NOT NULL DEFAULT '{}',
        added_at     timestamptz NOT NULL,
        first_opened timestamptz,
        opened_at    timestamptz NOT NULL,
        warned_at    timestamptz,
        ended_at     timestamptz,
        trial_until  timestamptz,
        trial_told   timestamptz,
        order_id     text,
        paid_until   timestamptz,
        removed_at   timestamptz,
        PRIMARY KEY (user_id, app_id)
      );
      CREATE INDEX store_installs_opened ON store_installs (opened_at) WHERE removed_at IS NULL AND ended_at IS NULL;
      -- What an app keeps for one person (the "save" use); deleted with the app.
      CREATE TABLE store_saves (
        user_id      text        NOT NULL REFERENCES users (id),
        app_id       text        NOT NULL REFERENCES store_apps (id),
        data         jsonb       NOT NULL,
        at           timestamptz NOT NULL,
        PRIMARY KEY (user_id, app_id)
      );
      CREATE TABLE store_reviews (
        id           text        PRIMARY KEY,
        app_id       text        NOT NULL REFERENCES store_apps (id),
        user_id      text        NOT NULL REFERENCES users (id),
        stars        integer     NOT NULL CHECK (stars BETWEEN 1 AND 5),
        words        text        NOT NULL DEFAULT '',
        used_days    integer     NOT NULL,
        at           timestamptz NOT NULL,
        reply        text,
        reply_at     timestamptz,
        removed_at   timestamptz,
        UNIQUE (app_id, user_id)
      );
      -- Sign in with YuhShi: one-time codes and the app's keys for one person. Only fingerprints are kept, never a key.
      CREATE TABLE store_keys (
        hash         text        PRIMARY KEY,
        kind         text        NOT NULL CHECK (kind IN ('code', 'access', 'refresh')),
        app_id       text        NOT NULL REFERENCES store_apps (id),
        user_id      text        NOT NULL REFERENCES users (id),
        challenge    text,
        return_to    text,
        ends_at      timestamptz,
        used_at      timestamptz,
        created_at   timestamptz NOT NULL
      );
      CREATE INDEX store_keys_person ON store_keys (app_id, user_id);
      CREATE TABLE store_calls (
        app_id       text        NOT NULL,
        user_id      text        NOT NULL,
        slot         text        NOT NULL,
        n            integer     NOT NULL,
        PRIMARY KEY (app_id, user_id, slot)
      );
    `,
  },
  {
    id: 'm3_004_work',
    sql: `
      -- YuhWork (registers/work.v1.json). People who offer services read its rules; who they are is checked by the
      -- partner, as for YuhMarket sellers (market_sellers).
      CREATE TABLE work_sellers (
        user_id  text        PRIMARY KEY REFERENCES users (id),
        rules_at timestamptz NOT NULL
      );
      -- What a person offers. "live" is the approved version people see; the columns are the working copy.
      CREATE TABLE work_services (
        id             text        PRIMARY KEY,
        owner_id       text        NOT NULL REFERENCES users (id),
        code           text        NOT NULL UNIQUE,
        category       text        NOT NULL,
        title          text        NOT NULL DEFAULT '',
        about          text        NOT NULL DEFAULT '',
        languages      text[]      NOT NULL DEFAULT '{}',
        pictures       text[]      NOT NULL DEFAULT '{}',
        from_price     integer,
        days           integer,
        state          text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'waiting', 'listed', 'declined', 'removed')),
        decline_reason text,
        live           jsonb,
        checked_by     text        REFERENCES users (id),
        paused_at      timestamptz,
        taken_down_at  timestamptz,
        listed_at      timestamptz,
        sent_at        timestamptz,
        created_at     timestamptz NOT NULL,
        updated_at     timestamptz NOT NULL
      );
      CREATE INDEX work_services_owner ON work_services (owner_id);
      CREATE INDEX work_services_listed ON work_services (listed_at) WHERE live IS NOT NULL;
      CREATE TABLE work_pictures (
        id          text        PRIMARY KEY,
        service_id  text        NOT NULL REFERENCES work_services (id),
        status      text        NOT NULL CHECK (status IN ('checking', 'shown', 'held', 'refused', 'escalated')),
        reason      text,
        storage_key text        NOT NULL,
        sizes       text        NOT NULL,
        width       integer     NOT NULL,
        height      integer     NOT NULL,
        created_at  timestamptz NOT NULL
      );
      CREATE INDEX work_pictures_checking ON work_pictures (created_at) WHERE status = 'checking';
      -- One piece of work between two people, from the first question to its end. Closed to everyone else.
      CREATE TABLE work_jobs (
        id             text        PRIMARY KEY,
        service_id     text        NOT NULL REFERENCES work_services (id),
        buyer_id       text        NOT NULL REFERENCES users (id),
        seller_id      text        NOT NULL REFERENCES users (id),
        title          text        NOT NULL,
        category       text        NOT NULL,
        brief          text        NOT NULL,
        wanted_days    integer,
        budget         integer,
        state          text        NOT NULL DEFAULT 'asked' CHECK (state IN ('asked', 'quoted', 'agreed', 'done', 'closed')),
        closed_why     text,
        quote_note     text,
        quote_until    timestamptz,
        -- Something new since they last opened it.
        buyer_new      boolean     NOT NULL DEFAULT false,
        seller_new     boolean     NOT NULL DEFAULT false,
        moved_at       timestamptz NOT NULL,
        created_at     timestamptz NOT NULL
      );
      CREATE INDEX work_jobs_buyer ON work_jobs (buyer_id, moved_at);
      CREATE INDEX work_jobs_seller ON work_jobs (seller_id, moved_at);
      -- The stages of the quote. Each one that is paid becomes its own order (market_orders, kind service).
      CREATE TABLE work_stages (
        id             text        PRIMARY KEY,
        job_id         text        NOT NULL REFERENCES work_jobs (id),
        n              integer     NOT NULL,
        title          text        NOT NULL,
        what           text        NOT NULL DEFAULT '',
        amount         integer     NOT NULL,
        days           integer     NOT NULL,
        revisions      integer     NOT NULL,
        revisions_used integer     NOT NULL DEFAULT 0,
        order_id       text        UNIQUE REFERENCES market_orders (id),
        due_at         timestamptz,
        started_at     timestamptz,
        late_at        timestamptz,
        new_due_at     timestamptz,
        cancel_asked   text,
        UNIQUE (job_id, n)
      );
      CREATE INDEX work_stages_due ON work_stages (due_at) WHERE order_id IS NOT NULL AND late_at IS NULL;
      -- The order conversation: what they write, and what happened, in one line of time.
      CREATE TABLE work_notes (
        id      text        PRIMARY KEY,
        job_id  text        NOT NULL REFERENCES work_jobs (id),
        user_id text        REFERENCES users (id),
        event   text,
        words   text        NOT NULL DEFAULT '',
        at      timestamptz NOT NULL
      );
      CREATE INDEX work_notes_job ON work_notes (job_id, at);
      -- What was handed over, round by round. Files stay with the order as proof.
      CREATE TABLE work_deliveries (
        id       text        PRIMARY KEY,
        stage_id text        NOT NULL REFERENCES work_stages (id),
        n        integer     NOT NULL,
        words    text        NOT NULL,
        changes  text,
        at       timestamptz NOT NULL,
        UNIQUE (stage_id, n)
      );
      CREATE TABLE work_files (
        id          text        PRIMARY KEY,
        job_id      text        NOT NULL REFERENCES work_jobs (id),
        owner_id    text        NOT NULL REFERENCES users (id),
        delivery_id text        REFERENCES work_deliveries (id),
        with_brief  boolean     NOT NULL DEFAULT false,
        name        text        NOT NULL,
        ext         text        NOT NULL,
        bytes       bigint      NOT NULL,
        storage_key text        NOT NULL,
        created_at  timestamptz NOT NULL
      );
      CREATE INDEX work_files_job ON work_files (job_id);
      -- Each time a staff member opens someone's work to settle a problem or a report.
      CREATE TABLE work_looks (
        staff_id text        NOT NULL REFERENCES users (id),
        job_id   text        NOT NULL REFERENCES work_jobs (id),
        at       timestamptz NOT NULL
      );
    `,
  },
  {
    // Whether people without YuhShi find it on yuhshi.com (registers/market.v1.json publicPages): off until its maker chooses it.
    id: 'm3_005_public',
    sql: `
      ALTER TABLE market_listings ADD COLUMN searchable boolean NOT NULL DEFAULT false;
      ALTER TABLE store_apps ADD COLUMN searchable boolean NOT NULL DEFAULT false;
      ALTER TABLE work_services ADD COLUMN searchable boolean NOT NULL DEFAULT false;
    `,
  },
  {
    // An app its buyer shares with the people in their YuhPass Fam (registers/store.v1.json family): only once they choose it.
    id: 'm3_006_family_apps',
    sql: `
      ALTER TABLE store_installs ADD COLUMN shared_at timestamptz;
      CREATE INDEX store_installs_shared ON store_installs (app_id) WHERE shared_at IS NOT NULL;
    `,
  },
  {
    // Apps in a business (registers/store.v1.json team): what an admin allows or marks as not for work, and the places
    // the owner paid for. A person takes a place themselves; which person has one is only on their own install. The businesses themselves are session
    // M5's and are made after this, so a closed one's rows are cleared by YuhStore's hourly job.
    id: 'm3_007_team_apps',
    sql: `
      CREATE TABLE org_apps (
        org_id  text        NOT NULL,
        app_id  text        NOT NULL REFERENCES store_apps (id) ON DELETE CASCADE,
        state   text        NOT NULL CHECK (state IN ('allowed', 'not-for-work')),
        at      timestamptz NOT NULL,
        PRIMARY KEY (org_id, app_id)
      );
      CREATE TABLE org_app_places (
        -- What the checkout was asked for ("app_…|org_…|5|1"): a renewal of the same places comes back to the same line.
        id        text        PRIMARY KEY,
        org_id    text        NOT NULL,
        app_id    text        NOT NULL REFERENCES store_apps (id) ON DELETE CASCADE,
        places    integer     NOT NULL CHECK (places > 0),
        order_id  text        NOT NULL,
        until     timestamptz,
        at        timestamptz NOT NULL
      );
      CREATE INDEX org_app_places_org ON org_app_places (org_id, app_id);
      ALTER TABLE store_installs ADD COLUMN org_id text, ADD COLUMN place_at timestamptz;
      CREATE INDEX store_installs_org ON store_installs (org_id, app_id) WHERE org_id IS NOT NULL;
    `,
  },
  {
    // What people write in YuhMarket, YuhStore and YuhWork, in other languages (apps/api/src/market/words.ts).
    id: 'm3_008_words',
    sql: `
      CREATE TABLE shop_translations (
        text_id     text        NOT NULL,
        field       text        NOT NULL,
        lang        text        NOT NULL,
        owner_id    text        NOT NULL REFERENCES users (id),
        kind        text        NOT NULL,
        from_lang   text        NOT NULL,
        words       text        NOT NULL,
        -- The words it was made from, and the ones its writer keeps as written: changed ones are translated again.
        source      text        NOT NULL,
        kept        text        NOT NULL DEFAULT '',
        at          timestamptz NOT NULL,
        improved_at timestamptz,
        looked_at   timestamptz,
        PRIMARY KEY (text_id, field, lang)
      );
      CREATE INDEX shop_translations_owner ON shop_translations (owner_id);
    `,
  },
  {
    // The virus check on files sold or handed over (registers/market.v1.json files.virusCheck): one line for each stored
    // file of YuhMarket and YuhWork and each mini app's file. It says nothing about a person; a file no line names is not checked yet.
    id: 'm3_009_file_check',
    sql: `
      CREATE TABLE shop_file_checks (
        storage_key text        PRIMARY KEY,
        state       text        NOT NULL CHECK (state IN ('waiting', 'clean', 'harmful', 'unsure')),
        -- The file's number at the scanning service while it is there; what found it, and when.
        ref         text,
        tries       integer     NOT NULL DEFAULT 0,
        next_at     timestamptz,
        checked_by  text,
        checked_at  timestamptz,
        created_at  timestamptz NOT NULL
      );
      CREATE INDEX shop_file_checks_next ON shop_file_checks (next_at) WHERE next_at IS NOT NULL;
    `,
  },
  {
    // A mini app shown to everyone in a G-YuhGo (registers/store.v1.json together): which app, who shows it and who
    // joined, only while it lasts. Deleted when it ends; nothing of what people do in the app ever reaches the server.
    id: 'm3_010_together',
    sql: `
      ALTER TABLE store_apps ADD COLUMN together text NOT NULL DEFAULT 'no' CHECK (together IN ('no', 'everyone', 'owners'));
      CREATE TABLE store_shown (
        id         text        PRIMARY KEY,
        room_id    text        NOT NULL UNIQUE REFERENCES go_rooms (id) ON DELETE CASCADE,
        app_id     text        NOT NULL REFERENCES store_apps (id) ON DELETE CASCADE,
        by_id      text        NOT NULL REFERENCES users (id),
        started_at timestamptz NOT NULL
      );
      CREATE TABLE store_shown_people (
        shown_id text    NOT NULL REFERENCES store_shown (id) ON DELETE CASCADE,
        user_id  text    NOT NULL REFERENCES users (id),
        seat     integer NOT NULL,
        PRIMARY KEY (shown_id, user_id),
        UNIQUE (shown_id, seat)
      );
    `,
  },
  {
    // YuhShi on basic phones (registers/basic-phone.v1.json; owner approved, 2026-12-25). Numbers are sealed; they are
    // found by a keyed hash. What someone typed in a report goes only into its case, a phone code only as a slow hash.
    id: 'm3_011_basic_phones',
    sql: `
      CREATE TABLE basic_phones (
        user_id      text        PRIMARY KEY REFERENCES users (id),
        phone_hash   text        NOT NULL UNIQUE,
        phone_sealed text        NOT NULL,
        last2        text        NOT NULL,
        country      text        NOT NULL,
        lang         text        NOT NULL,
        code_hash    text        NOT NULL,
        tries        integer     NOT NULL DEFAULT 0,
        locked_until timestamptz,
        wants        jsonb       NOT NULL,
        linked_at    timestamptz NOT NULL,
        used_at      timestamptz NOT NULL,
        -- Notices up to here were looked at for texts; and the last phrase sent.
        looked_at    timestamptz NOT NULL,
        phrase_day   text
      );
      -- Someone without an account who asked for the phrase each day and said they are 18 or older.
      CREATE TABLE basic_daily (
        phone_hash   text        PRIMARY KEY,
        phone_sealed text        NOT NULL,
        country      text        NOT NULL,
        lang         text        NOT NULL,
        started_at   timestamptz NOT NULL,
        phrase_day   text
      );
      -- Where a number is in the menu, for minutes; its language, for next time.
      CREATE TABLE basic_talks (
        phone_hash text        NOT NULL,
        way        text        NOT NULL CHECK (way IN ('dial', 'call')),
        session    text        NOT NULL,
        state      jsonb       NOT NULL,
        typed      text        NOT NULL DEFAULT '',
        at         timestamptz NOT NULL,
        PRIMARY KEY (phone_hash, way)
      );
      CREATE TABLE basic_choices (
        phone_hash text        PRIMARY KEY,
        lang       text,
        stopped_at timestamptz,
        at         timestamptz NOT NULL
      );
      -- What was sent to a number and when, to keep to the limits; days only. No words.
      CREATE TABLE basic_sent (
        id         text        PRIMARY KEY,
        phone_hash text        NOT NULL,
        kind       text        NOT NULL CHECK (kind IN ('text', 'answer', 'call', 'in')),
        at         timestamptz NOT NULL
      );
      CREATE INDEX basic_sent_number ON basic_sent (phone_hash, kind, at);
      CREATE TABLE basic_reports (
        case_id      text        PRIMARY KEY REFERENCES cases (id) ON DELETE CASCADE,
        number       text        NOT NULL,
        phone_hash   text        NOT NULL,
        phone_sealed text,
        lang         text        NOT NULL,
        at           timestamptz NOT NULL
      );
      -- YuhShi's own numbers and codes in each place, put in by staff once a partner gives them.
      CREATE TABLE basic_lines (
        country    text        NOT NULL,
        way        text        NOT NULL CHECK (way IN ('dial', 'text', 'call')),
        number     text        NOT NULL,
        partner    text        NOT NULL,
        cost       text        NOT NULL CHECK (cost IN ('free', 'usual')),
        by_id      text        NOT NULL REFERENCES users (id),
        at         timestamptz NOT NULL,
        PRIMARY KEY (country, way)
      );
    `,
  },
  {
    // A person's profile: its mode, who asked to keep up, and first messages (registers/profile-modes.v1.json; owner, 2026-12-29).
    id: 'm3_012_profile_modes',
    sql: `
      CREATE TABLE profile_modes (
        user_id   text        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        private   boolean     NOT NULL DEFAULT false,
        state     text        NOT NULL DEFAULT 'here' CHECK (state IN ('here', 'away', 'hidden')),
        until     timestamptz,
        reason    text,
        week      jsonb,
        reach     text[]      NOT NULL DEFAULT '{}',
        parts     jsonb       NOT NULL DEFAULT '{}',
        at        timestamptz NOT NULL
      );
      CREATE INDEX profile_modes_ends ON profile_modes (until) WHERE state <> 'here' AND until IS NOT NULL;
      -- Who could watch a video before its maker's profile was made private or hidden, so it comes back as it was.
      CREATE TABLE mode_videos (
        video_id text PRIMARY KEY REFERENCES video_posts (id) ON DELETE CASCADE,
        was      text NOT NULL
      );
      -- Asks to keep up with a private profile. A no stays here quietly for a while and is never told.
      CREATE TABLE keep_asks (
        asker_id  text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        person_id text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        at        timestamptz NOT NULL,
        no_at     timestamptz,
        PRIMARY KEY (asker_id, person_id)
      );
      CREATE INDEX keep_asks_person ON keep_asks (person_id, at) WHERE no_at IS NULL;
      -- One message to someone who keeps up with you. Both can write and call once it is answered.
      CREATE TABLE first_messages (
        from_id     text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        to_id       text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        at          timestamptz NOT NULL,
        answered_at timestamptz,
        no_at       timestamptz,
        PRIMARY KEY (from_id, to_id)
      );
      CREATE INDEX first_messages_to ON first_messages (to_id);
    `,
  },
  {
    // Licences with a number, and requests for one of its own (registers/market.v1.json licensing; owner, 2026-12-29).
    id: 'm3_013_licensing',
    sql: `
      -- Its maker takes requests; and the licence whose holder is the only one, while it runs.
      ALTER TABLE market_listings ADD COLUMN takes_asks boolean NOT NULL DEFAULT false;
      ALTER TABLE market_listings ADD COLUMN only_licence text;
      CREATE TABLE market_licences (
        id          text        PRIMARY KEY,
        number      text        NOT NULL UNIQUE,
        listing_id  text        NOT NULL REFERENCES market_listings (id),
        holder_id   text        NOT NULL REFERENCES users (id),
        kind        text        NOT NULL CHECK (kind IN ('personal', 'commercial', 'extended', 'own')),
        -- The row of market_owned that says whether it still runs.
        way         text        NOT NULL,
        order_id    text        NOT NULL UNIQUE,
        terms       text,
        what        text,
        place       text,
        length      text,
        only_one    boolean     NOT NULL DEFAULT false,
        videos      boolean     NOT NULL DEFAULT false,
        shown       boolean     NOT NULL DEFAULT false,
        named       boolean     NOT NULL DEFAULT false,
        at          timestamptz NOT NULL,
        until       timestamptz
      );
      CREATE INDEX market_licences_holder ON market_licences (holder_id, at);
      CREATE INDEX market_licences_listing ON market_licences (listing_id);
      CREATE TABLE market_licence_asks (
        id          text        PRIMARY KEY,
        listing_id  text        NOT NULL REFERENCES market_listings (id),
        asker_id    text        NOT NULL REFERENCES users (id),
        maker_id    text        NOT NULL REFERENCES users (id),
        what        text        NOT NULL,
        place       text        NOT NULL,
        length      text        NOT NULL,
        only_one    boolean     NOT NULL,
        videos      boolean     NOT NULL,
        state       text        NOT NULL DEFAULT 'asked' CHECK (state IN ('asked', 'priced', 'paid', 'closed')),
        closed_why  text,
        price       integer,
        good_until  timestamptz,
        licence_id  text,
        created_at  timestamptz NOT NULL,
        moved_at    timestamptz NOT NULL
      );
      CREATE INDEX market_licence_asks_asker ON market_licence_asks (asker_id, moved_at);
      CREATE INDEX market_licence_asks_maker ON market_licence_asks (maker_id, moved_at);
      CREATE UNIQUE INDEX market_licence_asks_open ON market_licence_asks (listing_id, asker_id) WHERE state IN ('asked', 'priced');
    `,
  },
  {
    id: 'm3_014_kind_words',
    sql: `
      -- Kind Words in YuhChat: someone said "This is fine between us" about one person's insults and strong language.
      -- Never the words. Seen by nobody else; the other phone only learns not to ask.
      CREATE TABLE chat_kind_fine (
        user_id  text        NOT NULL REFERENCES users (id),
        from_id  text        NOT NULL REFERENCES users (id),
        at       timestamptz NOT NULL,
        PRIMARY KEY (user_id, from_id)
      );
      -- YuhSupport: a helper ended the live chat because of hurtful words; live help for this case is back after this time.
      ALTER TABLE support_cases ADD COLUMN live_off_until timestamptz;
    `,
  },
  {
    // Violations (registers/violations.v1.json; owner, 2026-12-29: "same facebook style"): each decision says which count
    // it belongs to, its number in it, what is switched off and until when, and what was taken away so an appeal can put
    // it back. Words the public can read that may hurt wait in public_words for a person.
    id: 'm3_015_violations',
    sql: `
      ALTER TABLE decisions ADD COLUMN track text;
      ALTER TABLE decisions ADD COLUMN number integer;
      ALTER TABLE decisions ADD COLUMN limits text[];
      ALTER TABLE decisions ADD COLUMN more_limits text[];
      ALTER TABLE decisions ADD COLUMN more_until timestamptz;
      ALTER TABLE decisions ADD COLUMN what text;
      ALTER TABLE decisions ADD COLUMN subject_id text;
      ALTER TABLE decisions ADD COLUMN org_id text;
      -- Kept only while the decision can be appealed, then emptied.
      ALTER TABLE decisions ADD COLUMN taken jsonb;
      ALTER TABLE decisions ADD COLUMN closing text CHECK (closing IN ('asked', 'agreed', 'kept'));
      ALTER TABLE decisions ADD COLUMN second_by text REFERENCES users (id);
      ALTER TABLE decisions ADD COLUMN seen_at timestamptz;
      ALTER TABLE decisions ADD COLUMN learned_at timestamptz;
      ALTER TABLE decisions ADD COLUMN over_told boolean NOT NULL DEFAULT false;
      CREATE INDEX decisions_org ON decisions (org_id) WHERE org_id IS NOT NULL;
      CREATE INDEX decisions_subject ON decisions (subject_id) WHERE subject_id IS NOT NULL;
      CREATE TABLE public_words (
        kind       text        NOT NULL,
        id         text        NOT NULL,
        user_id    text        NOT NULL REFERENCES users (id),
        rule       text        NOT NULL,
        level      integer     NOT NULL,
        -- may: covered for readers; held: only its writer sees it; clear and breaks: a person has looked.
        state      text        NOT NULL CHECK (state IN ('may', 'held', 'clear', 'breaks')),
        words      text        NOT NULL,
        at         timestamptz NOT NULL,
        decided_by text        REFERENCES users (id),
        decided_at timestamptz,
        PRIMARY KEY (kind, id)
      );
      CREATE INDEX public_words_waiting ON public_words (level DESC, at) WHERE decided_at IS NULL;
      CREATE INDEX public_words_user ON public_words (user_id);
    `,
  },
  {
    id: 'm3_016_space_violations',
    sql: `
      -- Which YuhSpace a decision was in, so members' broken rules can be counted for it.
      ALTER TABLE decisions ADD COLUMN space_id text REFERENCES yuh_spaces (id);
      CREATE INDEX decisions_space ON decisions (space_id, decided_at) WHERE space_id IS NOT NULL;
      -- Waits for a moderator while the YuhSpace's posts are read first.
      ALTER TABLE yuh_space_posts ADD COLUMN waits boolean NOT NULL DEFAULT false;
      ALTER TABLE yuh_space_discussions ADD COLUMN waits boolean NOT NULL DEFAULT false;
      CREATE TABLE space_violations (
        id           text        PRIMARY KEY,
        space_id     text        NOT NULL REFERENCES yuh_spaces (id),
        decision_id  text        REFERENCES decisions (id) ON DELETE SET NULL,
        rule         text        NOT NULL,
        what         text        NOT NULL,
        subject_id   text,
        why          text        NOT NULL CHECK (why IN ('itself', 'runner', 'left', 'many')),
        number       integer     NOT NULL,
        outcome      text        NOT NULL,
        limits       text[]      NOT NULL DEFAULT '{}',
        until        timestamptz,
        decided_at   timestamptz NOT NULL,
        reviewer_id  text        NOT NULL REFERENCES users (id),
        closing      text        CHECK (closing IN ('asked', 'agreed', 'kept')),
        second_by    text        REFERENCES users (id),
        reversed_at  timestamptz,
        over_told    boolean     NOT NULL DEFAULT false,
        appeal_by    text        REFERENCES users (id),
        appeal_at    timestamptz,
        appeal_note  text,
        appeal_outcome text      CHECK (appeal_outcome IN ('upheld', 'overturned')),
        appeal_reviewer text     REFERENCES users (id),
        appeal_decided_at timestamptz,
        -- Members still to be told that it closed or opened again, and how far that got.
        tell         text        CHECK (tell IN ('closed', 'open')),
        tell_after   text        NOT NULL DEFAULT ''
      );
      CREATE INDEX space_violations_tell ON space_violations (id) WHERE tell IS NOT NULL;
      CREATE INDEX space_violations_space ON space_violations (space_id, decided_at);
      CREATE INDEX space_violations_open ON space_violations (decided_at) WHERE closing = 'asked' OR (appeal_at IS NOT NULL AND appeal_outcome IS NULL);
    `,
  },
];
