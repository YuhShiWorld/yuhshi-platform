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
];
