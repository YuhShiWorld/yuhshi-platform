/**
 * Database changes of build session M5 (plans, money and the Console). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.
 * Ids: 'm5_001_what_it_does', 'm5_002_…', in order. A change here may use tables from ../migrations.ts, never
 * another session's. Never edit one that has been merged: add a new one.
 */
export const m5Migrations: Array<{ id: string; sql: string }> = [
  {
    id: 'm5_001_orders',
    sql: `
      -- Everything bought in YuhShi (registers/billing.v1.json). One row per order; the price is the server's, and an
      -- order is paid only when the payment partner says so. No card or bank detail ever reaches YuhShi.
      CREATE TABLE pay_orders (
        id            text        PRIMARY KEY,
        user_id       text        NOT NULL REFERENCES users (id),
        kind          text        NOT NULL,
        item_id       text        NOT NULL,
        title         text        NOT NULL,
        amount_minor  integer     NOT NULL CHECK (amount_minor >= 0),
        currency      text        NOT NULL,
        country       text,
        seller_id     text        REFERENCES users (id),
        seller_minor  integer     NOT NULL DEFAULT 0 CHECK (seller_minor >= 0 AND seller_minor <= amount_minor),
        details       jsonb       NOT NULL DEFAULT '{}',
        status        text        NOT NULL,
        environment   text        NOT NULL,
        partner       text,
        partner_ref   text,
        next_url      text,
        client_key    text        NOT NULL,
        created_at    timestamptz NOT NULL,
        paid_at       timestamptz,
        UNIQUE (user_id, client_key)
      );
      CREATE INDEX pay_orders_status ON pay_orders (status, created_at);
      CREATE INDEX pay_orders_item ON pay_orders (kind, item_id, status);
      CREATE UNIQUE INDEX pay_orders_partner ON pay_orders (partner, partner_ref) WHERE partner_ref IS NOT NULL;
      -- What a person has through a paid order; taken away again with a refund, never deleted.
      CREATE TABLE pay_owned (
        order_id    text        PRIMARY KEY REFERENCES pay_orders (id),
        user_id     text        NOT NULL REFERENCES users (id),
        kind        text        NOT NULL,
        item_id     text        NOT NULL,
        at          timestamptz NOT NULL,
        removed_at  timestamptz
      );
      CREATE INDEX pay_owned_user ON pay_owned (user_id, kind, item_id);
      -- The running YuhPass period of a person who paid. users.pass_plan stays the one place every feature reads.
      CREATE TABLE pay_plans (
        user_id     text        PRIMARY KEY REFERENCES users (id),
        plan        text        NOT NULL,
        period      text        NOT NULL,
        started_at  timestamptz NOT NULL,
        ends_at     timestamptz,
        paid_minor  integer     NOT NULL,
        order_id    text        NOT NULL REFERENCES pay_orders (id)
      );
      CREATE INDEX pay_plans_end ON pay_plans (ends_at);
      -- Double entry: the lines of one posting always add up to nothing. Lines are only ever added.
      CREATE TABLE pay_ledger (
        id            text        PRIMARY KEY,
        posting       text        NOT NULL,
        account       text        NOT NULL,
        amount_minor  integer     NOT NULL CHECK (amount_minor <> 0),
        currency      text        NOT NULL,
        order_id      text        NOT NULL REFERENCES pay_orders (id),
        at            timestamptz NOT NULL,
        UNIQUE (posting, account)
      );
      CREATE INDEX pay_ledger_account ON pay_ledger (account, at);
      -- A seller's or teacher's money once the buyer has received what they bought: ready for the partner to pay out.
      CREATE TABLE pay_seller_credits (
        order_id      text        PRIMARY KEY REFERENCES pay_orders (id),
        user_id       text        NOT NULL REFERENCES users (id),
        amount_minor  integer     NOT NULL CHECK (amount_minor > 0),
        currency      text        NOT NULL,
        status        text        NOT NULL DEFAULT 'ready',
        at            timestamptz NOT NULL
      );
      CREATE INDEX pay_seller_credits_user ON pay_seller_credits (user_id, status);
    `,
  },
  {
    id: 'm5_002_family',
    sql: `
      -- YuhPass Fam: the person who pays and up to 4 more, each asked first and free to leave. One family at a time.
      CREATE TABLE pay_family (
        owner_id    text        NOT NULL REFERENCES users (id),
        member_id   text        NOT NULL REFERENCES users (id),
        state       text        NOT NULL CHECK (state IN ('invited', 'in')),
        at          timestamptz NOT NULL,
        PRIMARY KEY (owner_id, member_id),
        CHECK (owner_id <> member_id)
      );
      CREATE UNIQUE INDEX pay_family_one ON pay_family (member_id) WHERE state = 'in';
    `,
  },
  {
    id: 'm5_003_cart',
    sql: `
      -- YuhCart (owner, 2026-12-23): what someone is about to buy. Never a price: the server works that out each time it
      -- is looked at. A removed thing stays as 'gone' until the cart is cleared, so another phone can't bring it back.
      CREATE TABLE pay_carts (
        user_id     text        PRIMARY KEY REFERENCES users (id),
        changed_at  timestamptz NOT NULL
      );
      CREATE TABLE pay_cart_items (
        user_id     text        NOT NULL REFERENCES pay_carts (user_id) ON DELETE CASCADE,
        kind        text        NOT NULL,
        item_id     text        NOT NULL,
        qty         integer     NOT NULL DEFAULT 1 CHECK (qty > 0),
        state       text        NOT NULL CHECK (state IN ('in', 'later', 'gone')),
        -- Its name when it was last for sale, so a thing that is gone can still be named.
        title       text,
        added_at    timestamptz NOT NULL,
        changed_at  timestamptz NOT NULL,
        PRIMARY KEY (user_id, kind, item_id)
      );
      -- One payment for several orders. The orders keep their own seller, share and refund.
      CREATE TABLE pay_bundles (
        id            text        PRIMARY KEY,
        user_id       text        NOT NULL REFERENCES users (id),
        amount_minor  integer     NOT NULL CHECK (amount_minor >= 0),
        currency      text        NOT NULL,
        status        text        NOT NULL,
        environment   text        NOT NULL,
        partner       text,
        partner_ref   text,
        next_url      text,
        client_key    text        NOT NULL,
        created_at    timestamptz NOT NULL,
        paid_at       timestamptz,
        UNIQUE (user_id, client_key)
      );
      CREATE INDEX pay_bundles_status ON pay_bundles (status, created_at);
      CREATE UNIQUE INDEX pay_bundles_partner ON pay_bundles (partner, partner_ref) WHERE partner_ref IS NOT NULL;
      ALTER TABLE pay_orders ADD COLUMN bundle_id text REFERENCES pay_bundles (id);
      ALTER TABLE pay_orders ADD COLUMN qty integer NOT NULL DEFAULT 1 CHECK (qty > 0);
      -- Why an order was given back, in plain words for its buyer.
      ALTER TABLE pay_orders ADD COLUMN note text;
      CREATE INDEX pay_orders_bundle ON pay_orders (bundle_id);
    `,
  },
  {
    id: 'm5_004_cart_improvements',
    sql: `
      -- What the person last saw it cost, and when it was to happen: a change since is shown to them once.
      ALTER TABLE pay_cart_items ADD COLUMN seen_minor integer;
      ALTER TABLE pay_cart_items ADD COLUMN seen_when timestamptz;
      -- What was really taken: less than the total when something in it couldn't be given.
      ALTER TABLE pay_bundles ADD COLUMN charged_minor integer;
      -- Why an order was given back or never charged, as a short code the app says in the person's language.
      ALTER TABLE pay_orders ADD COLUMN note_why text;
      -- For the receipt: the licence or ticket in words, and the tax inside the price.
      ALTER TABLE pay_orders ADD COLUMN option text;
      ALTER TABLE pay_orders ADD COLUMN tax_minor integer NOT NULL DEFAULT 0 CHECK (tax_minor >= 0);
    `,
  },
  {
    id: 'm5_005_switches',
    sql: `
      -- Features staff switch on and off, everywhere ('*') or in one place (registers/switches.v1.json).
      CREATE TABLE feature_switches (
        feature     text        NOT NULL,
        place       text        NOT NULL,
        is_on       boolean     NOT NULL,
        changed_at  timestamptz NOT NULL,
        PRIMARY KEY (feature, place)
      );
      -- Waiting for a second staff member.
      CREATE TABLE feature_switch_asks (
        feature     text        NOT NULL,
        place       text        NOT NULL,
        asked_by    text        NOT NULL REFERENCES users (id),
        asked_at    timestamptz NOT NULL,
        PRIMARY KEY (feature, place)
      );
      -- Every step, kept: who asked, who agreed, who switched off and why.
      CREATE TABLE feature_switch_steps (
        id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        feature     text        NOT NULL,
        place       text        NOT NULL,
        step        text        NOT NULL CHECK (step IN ('asked', 'on', 'off', 'taken-back')),
        by_id       text        NOT NULL REFERENCES users (id),
        note        text,
        at          timestamptz NOT NULL
      );
      CREATE INDEX feature_switch_steps_at ON feature_switch_steps (at);
    `,
  },
  {
    id: 'm5_006_pay_partners',
    sql: `
      -- One shared source of exchange rates: what one US dollar buys, asked of the payment partners (rates.ts).
      CREATE TABLE fx_rates (
        currency    text             PRIMARY KEY CHECK (currency ~ '^[A-Z]{3}$'),
        rate        double precision NOT NULL CHECK (rate > 0),
        source      text             NOT NULL,
        at          timestamptz      NOT NULL
      );
      -- What is charged, in the buyer's own currency. The price, the seller's part and the ledger stay in US cents.
      -- Empty on orders made before this: those were charged at their price.
      ALTER TABLE pay_orders ADD COLUMN charge_minor bigint CHECK (charge_minor >= 0);
      ALTER TABLE pay_orders ADD COLUMN charge_currency text;
      ALTER TABLE pay_bundles ADD COLUMN charge_minor bigint CHECK (charge_minor >= 0);
      ALTER TABLE pay_bundles ADD COLUMN charge_currency text;
      -- What was taken of a held payment, in the currency it was charged in.
      ALTER TABLE pay_bundles ADD COLUMN took_minor bigint;
      -- Giving money back: when it began, when the partner was last asked, and the partner's own number for it.
      ALTER TABLE pay_orders ADD COLUMN back_since timestamptz;
      ALTER TABLE pay_orders ADD COLUMN back_asked_at timestamptz;
      ALTER TABLE pay_orders ADD COLUMN back_ref text;
      ALTER TABLE pay_orders ADD COLUMN back_minor bigint;
      ALTER TABLE pay_orders ADD COLUMN back_currency text;
      -- Payments staff looked at: what they did and why. Never changed or removed.
      CREATE TABLE pay_looks (
        id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        payment_id  text        NOT NULL,
        did         text        NOT NULL CHECK (did IN ('back', 'settled')),
        by_id       text        NOT NULL REFERENCES users (id),
        note        text        NOT NULL,
        at          timestamptz NOT NULL
      );
      CREATE INDEX pay_looks_payment ON pay_looks (payment_id);
    `,
  },
  {
    id: 'm5_007_renewals',
    sql: `
      -- Ways to pay a person asked to keep. YuhShi has the partner's key to it, sealed, and what its owner knows it by;
      -- never a card number.
      CREATE TABLE pay_ways (
        id          text        PRIMARY KEY,
        user_id     text        NOT NULL REFERENCES users (id),
        partner     text        NOT NULL,
        sealed      text,
        brand       text,
        last4       text,
        expires     text,
        added_at    timestamptz NOT NULL,
        removed_at  timestamptz
      );
      CREATE INDEX pay_ways_user ON pay_ways (user_id) WHERE removed_at IS NULL;
      -- What runs for a paid time, and whether it renews by itself: only ever because its owner switched it on.
      CREATE TABLE pay_renewals (
        user_id          text        NOT NULL REFERENCES users (id),
        kind             text        NOT NULL,
        item_id          text        NOT NULL,
        title            text        NOT NULL,
        period           text        NOT NULL CHECK (period IN ('monthly', 'yearly')),
        ends_at          timestamptz NOT NULL,
        is_on            boolean     NOT NULL DEFAULT false,
        way_id           text        REFERENCES pay_ways (id),
        lang             text        NOT NULL DEFAULT 'en',
        -- What its owner was told it will cost, and from when it may be charged. Exactly this is charged, or less.
        price_minor      integer,
        charge_minor     bigint,
        charge_currency  text,
        told_at          timestamptz,
        charge_from      timestamptz,
        tries            integer     NOT NULL DEFAULT 0,
        tried_at         timestamptz,
        order_id         text        REFERENCES pay_orders (id),
        problem          text        CHECK (problem IN ('declined', 'gone')),
        PRIMARY KEY (user_id, kind, item_id)
      );
      CREATE INDEX pay_renewals_ends ON pay_renewals (ends_at);
      ALTER TABLE pay_orders ADD COLUMN period text;
      -- The buyer asked: keep this way to pay ('want', then 'done' or 'no'), and renew by itself with it.
      ALTER TABLE pay_orders ADD COLUMN keep_way text;
      ALTER TABLE pay_orders ADD COLUMN renew boolean NOT NULL DEFAULT false;
      ALTER TABLE pay_orders ADD COLUMN lang text;
      -- Charged by the clock to a kept way, or by its owner with one.
      ALTER TABLE pay_orders ADD COLUMN by_itself boolean NOT NULL DEFAULT false;
      ALTER TABLE pay_orders ADD COLUMN way_id text;
      -- When its owner was told it renewed.
      ALTER TABLE pay_orders ADD COLUMN said_at timestamptz;
      ALTER TABLE pay_bundles ADD COLUMN way_id text;
      -- A thing that is paid for a time is someone's until then.
      ALTER TABLE pay_owned ADD COLUMN until timestamptz;
      -- The receipt by email, once.
      ALTER TABLE pay_orders ADD COLUMN receipt_at timestamptz;
      ALTER TABLE pay_bundles ADD COLUMN receipt_at timestamptz;
      -- Receipts by email start now: what was bought before is not sent.
      UPDATE pay_orders SET receipt_at = created_at;
      UPDATE pay_bundles SET receipt_at = created_at;
    `,
  },
  {
    id: 'm5_008_payouts',
    sql: `
      -- Where someone's money goes: the partner's own key to it, sealed, and what its owner knows it by.
      CREATE TABLE pay_payees (
        user_id      text        PRIMARY KEY REFERENCES users (id),
        partner      text        NOT NULL,
        country      text        NOT NULL,
        sealed       text        NOT NULL,
        place        text,
        kind         text,
        last4        text,
        -- Whose it is: the partner said so and it matched, or a person at YuhShi looks at the first payout.
        name_checked boolean     NOT NULL DEFAULT false,
        name_hash    text        NOT NULL,
        ready        boolean     NOT NULL DEFAULT false,
        problem      boolean     NOT NULL DEFAULT false,
        set_at       timestamptz NOT NULL,
        usable_from  timestamptz NOT NULL
      );
      CREATE TABLE pay_payouts (
        id             text        PRIMARY KEY,
        user_id        text        NOT NULL REFERENCES users (id),
        client_key     text        NOT NULL,
        partner        text        NOT NULL,
        country        text        NOT NULL,
        -- US cents: all of it, the partner's fee in it, and what of it came from sales (the rest is YuhPoints cashed out).
        usd_minor      integer     NOT NULL CHECK (usd_minor > 0),
        fee_minor      integer     NOT NULL DEFAULT 0 CHECK (fee_minor >= 0),
        sales_minor    integer     NOT NULL,
        send_minor     bigint      NOT NULL CHECK (send_minor > 0),
        send_currency  text        NOT NULL,
        free           boolean     NOT NULL,
        status         text        NOT NULL CHECK (status IN ('looking', 'sending', 'sent', 'failed', 'stopped')),
        why            text,
        partner_ref    text,
        -- Sent again only after the partner said clearly it was not done: each time under its own number.
        attempt        integer     NOT NULL DEFAULT 1,
        next_at        timestamptz,
        looked         boolean     NOT NULL DEFAULT false,
        lang           text,
        place          text,
        last4          text,
        created_at     timestamptz NOT NULL,
        done_at        timestamptz,
        environment    text        NOT NULL,
        UNIQUE (user_id, client_key)
      );
      CREATE INDEX pay_payouts_status ON pay_payouts (status, next_at);
      -- One at a time for each person.
      CREATE UNIQUE INDEX pay_payouts_one ON pay_payouts (user_id) WHERE status IN ('looking', 'sending');
      ALTER TABLE pay_seller_credits ADD COLUMN payout_id text REFERENCES pay_payouts (id);
      ALTER TABLE points_payouts ADD COLUMN payout_id text REFERENCES pay_payouts (id);
      -- A payout is about many orders, so its lines in the ledger name none.
      ALTER TABLE pay_ledger ALTER COLUMN order_id DROP NOT NULL;
      -- Who someone is, checked by a licensed partner before they are paid: only yes or no is kept.
      CREATE TABLE pay_identity (
        id          text        PRIMARY KEY,
        user_id     text        NOT NULL REFERENCES users (id),
        status      text        NOT NULL CHECK (status IN ('checking', 'passed', 'no-match', 'failed')),
        sealed_ref  text,
        -- The real name it was checked for, only as a fingerprint: another name needs another check.
        name_hash   text        NOT NULL,
        at          timestamptz NOT NULL
      );
      CREATE INDEX pay_identity_user ON pay_identity (user_id, at);
      -- How often details were tried today, so nobody looks up other people's accounts here.
      CREATE TABLE pay_payee_tries (
        user_id     text        PRIMARY KEY REFERENCES users (id),
        day         text        NOT NULL,
        tries       integer     NOT NULL
      );
      CREATE TABLE pay_payout_looks (
        id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        payout_id   text        NOT NULL REFERENCES pay_payouts (id),
        did         text        NOT NULL CHECK (did IN ('send', 'stop')),
        by_id       text        NOT NULL REFERENCES users (id),
        note        text        NOT NULL,
        at          timestamptz NOT NULL
      );
    `,
  },
  {
    id: 'm5_009_gift_shop',
    sql: `
      -- YuhGifts someone bought and hasn't sent yet: one row for each payment. What they paid for each is kept, so a
      -- later price never changes what reaches the receiver or what comes back.
      CREATE TABLE gift_lots (
        order_id      text        PRIMARY KEY REFERENCES pay_orders (id),
        user_id       text        NOT NULL REFERENCES users (id),
        gift_id       text        NOT NULL,
        qty           integer     NOT NULL CHECK (qty > 0),
        left_qty      integer     NOT NULL CHECK (left_qty >= 0),
        back_qty      integer     NOT NULL DEFAULT 0 CHECK (back_qty >= 0),
        each_minor    integer     NOT NULL CHECK (each_minor > 0),
        at            timestamptz NOT NULL,
        back_until    timestamptz NOT NULL
      );
      CREATE INDEX gift_lots_user ON gift_lots (user_id, gift_id, at);
      -- For people who asked for a day to think: what they want to buy, and from when they can pay.
      CREATE TABLE gift_waits (
        user_id       text        NOT NULL REFERENCES users (id),
        item_id       text        NOT NULL,
        ready_at      timestamptz NOT NULL,
        PRIMARY KEY (user_id, item_id)
      );
      -- A gift paid with money (paid_with 'money'): its value in US cents, when it reaches the receiver, and how.
      ALTER TABLE gifts_given ADD COLUMN lot_id text REFERENCES gift_lots (order_id);
      ALTER TABLE gifts_given ADD COLUMN value_minor integer NOT NULL DEFAULT 0;
      ALTER TABLE gifts_given ADD COLUMN arrives text NOT NULL DEFAULT 'points';
      ALTER TABLE gifts_given ADD COLUMN cash_minor integer NOT NULL DEFAULT 0;
      ALTER TABLE gifts_given ADD COLUMN ready_at timestamptz;
      ALTER TABLE gifts_given ADD COLUMN released_at timestamptz;
      ALTER TABLE gifts_given ADD COLUMN cash_status text;
      ALTER TABLE gifts_given ADD COLUMN payout_id text REFERENCES pay_payouts (id);
      CREATE INDEX gifts_given_coming ON gifts_given (ready_at) WHERE paid_with = 'money' AND released_at IS NULL;
      -- Only part of an order given back: that part in US cents.
      ALTER TABLE pay_orders ADD COLUMN back_usd_minor integer;
    `,
  },
  {
    id: 'm5_010_tickets',
    sql: `
      -- Tickets for YuhEvents (registers/events.v1.json tickets): the host's price in US cents, empty for a free event.
      ALTER TABLE yuh_events ADD COLUMN price_cents integer CHECK (price_cents > 0);
      -- A ticket: its order, and until when giving it up brings the money back.
      ALTER TABLE yuh_event_people ADD COLUMN paid boolean NOT NULL DEFAULT false;
      ALTER TABLE yuh_event_people ADD COLUMN order_id text REFERENCES market_orders (id);
      ALTER TABLE yuh_event_people ADD COLUMN back_until timestamptz;
      CREATE INDEX yuh_event_people_order ON yuh_event_people (order_id) WHERE order_id IS NOT NULL;
      -- YuhAddon Event Extras: the payment it came with, and the recording it allows.
      ALTER TABLE yuh_events ADD COLUMN extras_order_id text REFERENCES pay_orders (id);
      ALTER TABLE yuh_events ADD COLUMN record boolean NOT NULL DEFAULT false;
      ALTER TABLE yuh_events ADD COLUMN recording_status text CHECK (recording_status IN ('recording', 'checking', 'ready', 'removed', 'escalated', 'failed', 'deleted'));
      ALTER TABLE yuh_events ADD COLUMN recording_ref text;
      ALTER TABLE yuh_events ADD COLUMN recording_key text;
      ALTER TABLE yuh_events ADD COLUMN recording_seconds integer;
      ALTER TABLE yuh_events ADD COLUMN recording_until timestamptz;
      ALTER TABLE yuh_events ADD COLUMN recording_tries integer NOT NULL DEFAULT 0;
      ALTER TABLE yuh_events ADD COLUMN recording_shared boolean NOT NULL DEFAULT false;
      CREATE INDEX yuh_events_recording ON yuh_events (recording_status) WHERE recording_status IN ('recording', 'checking', 'ready');
    `,
  },
  {
    id: 'm5_011_post_feature',
    sql: `
      -- The service a YuhBlog post is about (registers/switches.v1.json features), so people don't get posts about
      -- something that isn't open where they are. live_feature goes with the approved words.
      ALTER TABLE blog_posts ADD COLUMN feature text;
      ALTER TABLE blog_posts ADD COLUMN live_feature text;
    `,
  },
  {
    id: 'm5_012_business',
    sql: `
      -- YuhBusiness (registers/business.v1.json): a business, the people in it or asked in, and its YuhOrg plan.
      CREATE TABLE orgs (
        id          text        PRIMARY KEY,
        owner_id    text        NOT NULL REFERENCES users (id),
        name        text        NOT NULL,
        kind        text        NOT NULL,
        country     text,
        about       text,
        -- How many seats the owner wants from the next payment on.
        seats_next  integer     NOT NULL DEFAULT 2 CHECK (seats_next > 0),
        created_at  timestamptz NOT NULL
      );
      CREATE INDEX orgs_owner ON orgs (owner_id);
      CREATE TABLE org_people (
        org_id   text        NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id  text        NOT NULL REFERENCES users (id),
        role     text        NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
        state    text        NOT NULL CHECK (state IN ('invited', 'in')),
        at       timestamptz NOT NULL,
        PRIMARY KEY (org_id, user_id)
      );
      CREATE INDEX org_people_user ON org_people (user_id, state);
      CREATE UNIQUE INDEX org_people_owner ON org_people (org_id) WHERE role = 'owner';
      CREATE TABLE org_plans (
        org_id      text        PRIMARY KEY REFERENCES orgs (id) ON DELETE CASCADE,
        tier        text        NOT NULL CHECK (tier IN ('team', 'business')),
        period      text        NOT NULL CHECK (period IN ('monthly', 'yearly')),
        seats       integer     NOT NULL CHECK (seats > 0),
        -- Fewer seats, paid for from a later day on.
        later_seats integer,
        later_from  timestamptz,
        -- What one seat costs for one period, in US cents: what an unused day is worth.
        seat_minor  integer     NOT NULL,
        started_at  timestamptz NOT NULL,
        ends_at     timestamptz NOT NULL,
        order_id    text        NOT NULL REFERENCES pay_orders (id)
      );
      CREATE INDEX org_plans_ends ON org_plans (ends_at);
      -- A plan someone was given without paying, kept while a seat in a business takes its place.
      ALTER TABLE users ADD COLUMN pass_given text;
    `,
  },
  {
    id: 'm5_013_ads',
    sql: `
      -- YuhAds (registers/ads.v1.json). An ad belongs to a business; the person who made it is the one whose listing,
      -- event or lesson it can promote. Money is counted in thousandths of a US cent.
      CREATE TABLE ads (
        id           text        PRIMARY KEY,
        org_id       text        REFERENCES orgs (id) ON DELETE SET NULL,
        maker_id     text        REFERENCES users (id),
        name         text        NOT NULL,
        format       text        NOT NULL,
        thing_kind   text,
        thing_id     text,
        link         text,
        link_host    text,
        link_at      timestamptz,
        headline     text        NOT NULL DEFAULT '',
        words        text        NOT NULL DEFAULT '',
        lang         text        NOT NULL,
        subject      text,
        search_words text[]      NOT NULL DEFAULT '{}',
        countries    text[]      NOT NULL DEFAULT '{}',
        languages    text[]      NOT NULL DEFAULT '{}',
        topics       text[]      NOT NULL DEFAULT '{}',
        pay_by       text        NOT NULL DEFAULT 'views' CHECK (pay_by IN ('views', 'clicks', 'done')),
        -- A moving picture: one of the maker's own posted videos.
        video_id     text,
        -- A sponsored mission: its own YuhTopic and the reward in words.
        tag          text,
        reward       text        NOT NULL DEFAULT '',
        bid_cents    integer     NOT NULL,
        daily_cents  integer     NOT NULL,
        starts_on    date        NOT NULL,
        ends_on      date,
        state        text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'checking', 'fix', 'team', 'declined', 'running', 'ended', 'gone')),
        checks       jsonb       NOT NULL DEFAULT '[]',
        reason       text,
        note         text,
        paused       boolean     NOT NULL DEFAULT false,
        -- Makes the codes that count people reached for this ad alone; gone with the ad.
        key          text,
        sent_at      timestamptz,
        decided_at   timestamptz,
        created_at   timestamptz NOT NULL,
        updated_at   timestamptz NOT NULL
      );
      CREATE INDEX ads_org ON ads (org_id, created_at);
      CREATE INDEX ads_running ON ads (format) WHERE state = 'running';
      CREATE INDEX ads_waiting ON ads (sent_at) WHERE state IN ('checking', 'team');
      CREATE INDEX ads_maker ON ads (maker_id);
      -- Who decided what about an ad, and why. Kept as long as the ad's payment records.
      CREATE TABLE ad_decisions (
        id     bigserial   PRIMARY KEY,
        ad_id  text        NOT NULL,
        did    text        NOT NULL CHECK (did IN ('approve', 'decline', 'stop')),
        reason text,
        note   text,
        by_id  text        REFERENCES users (id),
        at     timestamptz NOT NULL
      );
      -- Money a business added, used from the oldest on.
      CREATE TABLE ad_money (
        order_id    text        PRIMARY KEY REFERENCES pay_orders (id),
        org_id      text        NOT NULL,
        user_id     text        NOT NULL REFERENCES users (id),
        paid_cents  integer     NOT NULL,
        left_milli  bigint      NOT NULL CHECK (left_milli >= 0),
        -- What the ledger already says was used, in cents.
        posted_cents integer    NOT NULL DEFAULT 0,
        back_cents  integer     NOT NULL DEFAULT 0,
        told        boolean     NOT NULL DEFAULT false,
        at          timestamptz NOT NULL
      );
      CREATE INDEX ad_money_org ON ad_money (org_id, at);
      -- An ad handed to a screen, until it is seen or tapped; gone the next day. who is the ad's own code, never an id.
      CREATE TABLE ad_shows (
        id         text        PRIMARY KEY,
        ad_id      text        NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        who        text        NOT NULL,
        pay_by     text        NOT NULL,
        milli      integer     NOT NULL,
        at         timestamptz NOT NULL,
        seen_at    timestamptz,
        tapped_at  timestamptz
      );
      CREATE INDEX ad_shows_at ON ad_shows (at);
      CREATE TABLE ad_reach (
        ad_id text    NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        who   text    NOT NULL,
        day   date    NOT NULL,
        n     integer NOT NULL,
        PRIMARY KEY (ad_id, day, who)
      );
      CREATE TABLE ad_days (
        ad_id  text    NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        day    date    NOT NULL,
        views  integer NOT NULL DEFAULT 0,
        clicks integer NOT NULL DEFAULT 0,
        milli  bigint  NOT NULL DEFAULT 0,
        done   integer NOT NULL DEFAULT 0,
        PRIMARY KEY (ad_id, day)
      );
      -- Who finished a sponsored mission, once each, by the ad's own code, never an id.
      CREATE TABLE ad_done (
        ad_id text NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        who   text NOT NULL,
        PRIMARY KEY (ad_id, who)
      );
    `,
  },
  {
    // YuhAds, more places (owner, 2026-12-24): the phrase of the day's one business per country a day; a YuhSpace owner's
    // switch for ads in their feed (off by default); Ask the business, where the business sees the words and never who;
    // sales inside YuhShi after a tap, as a total only.
    id: 'm5_014_ads_more',
    sql: `
      CREATE TABLE ad_today (
        country text NOT NULL,
        day     date NOT NULL,
        ad_id   text NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        PRIMARY KEY (country, day)
      );
      ALTER TABLE yuh_spaces ADD COLUMN ads_on boolean NOT NULL DEFAULT false;
      CREATE TABLE ad_asks (
        id          text        PRIMARY KEY,
        ad_id       text        NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        org_id      text        NOT NULL,
        asker_id    text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        words       text        NOT NULL,
        lang        text        NOT NULL DEFAULT 'en',
        answer      text,
        answered_by text,
        asked_at    timestamptz NOT NULL,
        answered_at timestamptz
      );
      CREATE INDEX ad_asks_ad ON ad_asks (ad_id, asked_at);
      ALTER TABLE ad_days ADD COLUMN sales integer NOT NULL DEFAULT 0;
      ALTER TABLE ad_shows ADD COLUMN counted_sale boolean NOT NULL DEFAULT false;
      `,
  },
  {
    id: 'm5_015_campaigns',
    sql: `
      -- YuhCampaign (registers/campaign.v1.json). A brief belongs to a business; brand is its name when it was sent, so
      -- the label on what was posted stays when the business closes.
      CREATE TABLE campaigns (
        id          text        PRIMARY KEY,
        org_id      text        REFERENCES orgs (id) ON DELETE SET NULL,
        maker_id    text        REFERENCES users (id),
        brand       text        NOT NULL,
        title       text        NOT NULL DEFAULT '',
        brief       text        NOT NULL DEFAULT '',
        lang        text        NOT NULL,
        category    text        NOT NULL,
        post_kind   text        NOT NULL,
        post_count  integer     NOT NULL CHECK (post_count > 0),
        post_days   integer     NOT NULL,
        changes     integer     NOT NULL,
        countries   text[]      NOT NULL DEFAULT '{}',
        languages   text[]      NOT NULL DEFAULT '{}',
        pay_cents   integer     NOT NULL,
        places      integer     NOT NULL,
        apply_by    date        NOT NULL,
        state       text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'team', 'declined', 'open', 'closed', 'gone')),
        reason      text,
        note        text,
        sent_at     timestamptz,
        decided_at  timestamptz,
        opened_at   timestamptz,
        created_at  timestamptz NOT NULL,
        updated_at  timestamptz NOT NULL
      );
      CREATE INDEX campaigns_org ON campaigns (org_id, created_at);
      CREATE INDEX campaigns_open ON campaigns (opened_at) WHERE state = 'open';
      CREATE INDEX campaigns_team ON campaigns (sent_at) WHERE state = 'team';
      CREATE INDEX campaigns_maker ON campaigns (maker_id);
      -- One creator in one campaign, from applying to the end.
      CREATE TABLE campaign_places (
        id           text        PRIMARY KEY,
        campaign_id  text        NOT NULL REFERENCES campaigns (id),
        user_id      text        NOT NULL REFERENCES users (id),
        words        text        NOT NULL,
        samples      text[]      NOT NULL DEFAULT '{}',
        state        text        NOT NULL DEFAULT 'applied' CHECK (state IN ('applied', 'no', 'withdrawn', 'chosen', 'shown', 'ok', 'posting', 'posted', 'done', 'stopped')),
        order_id     text        REFERENCES market_orders (id),
        changes_used integer     NOT NULL DEFAULT 0,
        due_at       timestamptz,
        late_at      timestamptz,
        shown_at     timestamptz,
        brand_new    boolean     NOT NULL DEFAULT false,
        creator_new  boolean     NOT NULL DEFAULT false,
        moved_at     timestamptz NOT NULL,
        created_at   timestamptz NOT NULL,
        UNIQUE (campaign_id, user_id)
      );
      CREATE INDEX campaign_places_user ON campaign_places (user_id, state);
      CREATE INDEX campaign_places_order ON campaign_places (order_id) WHERE order_id IS NOT NULL;
      -- The videos made for a campaign. While a row is here the video says "Paid partnership" with this brand.
      CREATE TABLE campaign_videos (
        video_id  text        PRIMARY KEY REFERENCES video_posts (id) ON DELETE CASCADE,
        place_id  text        NOT NULL REFERENCES campaign_places (id),
        brand     text        NOT NULL,
        at        timestamptz NOT NULL
      );
      -- The brand again on the video itself, so every place that shows a video has it without asking.
      ALTER TABLE video_posts ADD COLUMN paid_by text;
      CREATE INDEX campaign_videos_place ON campaign_videos (place_id);
      CREATE TABLE campaign_notes (
        id        text        PRIMARY KEY,
        place_id  text        NOT NULL REFERENCES campaign_places (id),
        user_id   text        REFERENCES users (id),
        by_brand  boolean     NOT NULL,
        event     text,
        words     text        NOT NULL DEFAULT '',
        at        timestamptz NOT NULL
      );
      CREATE INDEX campaign_notes_place ON campaign_notes (place_id, at);
      -- What staff decided about a brief, and why.
      CREATE TABLE campaign_decisions (
        id          bigserial   PRIMARY KEY,
        campaign_id text        NOT NULL,
        did         text        NOT NULL CHECK (did IN ('approve', 'decline', 'stop')),
        reason      text,
        note        text,
        by_id       text        REFERENCES users (id),
        at          timestamptz NOT NULL
      );
    `,
  },
  {
    id: 'm5_016_insights',
    sql: `
      -- YuhInsights (registers/insights.v1.json). Who opened what a business's owner offers, by a code made with the owner's
      -- own key: never an id, and it can't be compared with another owner's.
      CREATE TABLE insight_keys (
        user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        key     text NOT NULL
      );
      CREATE TABLE insight_visits (
        owner_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        day      date NOT NULL,
        who      text NOT NULL,
        country  text,
        PRIMARY KEY (owner_id, day, who)
      );
      CREATE INDEX insight_visits_day ON insight_visits (day);
      CREATE TABLE insight_reports (
        id         text        PRIMARY KEY,
        org_id     text        NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        maker_id   text        NOT NULL REFERENCES users (id),
        name       text        NOT NULL,
        days       integer,
        from_day   date        NOT NULL,
        to_day     date        NOT NULL,
        data       jsonb       NOT NULL,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL
      );
      CREATE INDEX insight_reports_org ON insight_reports (org_id, updated_at);
      -- Who in the team may open a report or a survey's results.
      CREATE TABLE insight_shares (
        subject_id text        NOT NULL,
        org_id     text        NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id    text        NOT NULL REFERENCES users (id),
        at         timestamptz NOT NULL,
        PRIMARY KEY (subject_id, user_id)
      );
      CREATE INDEX insight_shares_user ON insight_shares (user_id);
      -- A registered non-profit or a university, checked by a person: the lower fee.
      ALTER TABLE orgs ADD COLUMN nonprofit_at timestamptz;
      CREATE TABLE surveys (
        id          text        PRIMARY KEY,
        org_id      text        REFERENCES orgs (id) ON DELETE SET NULL,
        maker_id    text        REFERENCES users (id),
        brand       text        NOT NULL,
        title       text        NOT NULL DEFAULT '',
        purpose     text        NOT NULL DEFAULT '',
        lang        text        NOT NULL,
        countries   text[]      NOT NULL DEFAULT '{}',
        questions   jsonb       NOT NULL DEFAULT '[]',
        minutes     integer     NOT NULL,
        hour_cents  integer     NOT NULL,
        people      integer     NOT NULL,
        open_days   integer     NOT NULL,
        registered  text        NOT NULL DEFAULT '',
        state       text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'team', 'declined', 'ready', 'open', 'closed', 'gone')),
        reason      text,
        note        text,
        pay_cents   integer,
        fee_cents   integer,
        order_id    text        REFERENCES pay_orders (id),
        sent_at     timestamptz,
        decided_at  timestamptz,
        opened_at   timestamptz,
        closes_at   timestamptz,
        closed_at   timestamptz,
        settled_at  timestamptz,
        totals      jsonb,
        created_at  timestamptz NOT NULL,
        updated_at  timestamptz NOT NULL
      );
      CREATE INDEX surveys_org ON surveys (org_id, created_at);
      CREATE INDEX surveys_open ON surveys (opened_at) WHERE state = 'open';
      CREATE INDEX surveys_team ON surveys (sent_at) WHERE state = 'team';
      CREATE INDEX surveys_maker ON surveys (maker_id);
      -- One person's answers to one survey. The business never sees this row, only totals.
      CREATE TABLE survey_takes (
        id          text        PRIMARY KEY,
        survey_id   text        NOT NULL REFERENCES surveys (id),
        user_id     text        NOT NULL REFERENCES users (id),
        country     text,
        state       text        NOT NULL DEFAULT 'started' CHECK (state IN ('started', 'left', 'sent', 'look', 'paid', 'refused', 'appealed', 'final')),
        answers     jsonb,
        signs       text[]      NOT NULL DEFAULT '{}',
        started_at  timestamptz NOT NULL,
        until       timestamptz NOT NULL,
        sent_at     timestamptz,
        decided_at  timestamptz,
        reason      text,
        appeal      text,
        by_id       text        REFERENCES users (id),
        UNIQUE (survey_id, user_id)
      );
      CREATE INDEX survey_takes_user ON survey_takes (user_id, started_at);
      CREATE INDEX survey_takes_waits ON survey_takes (state, sent_at) WHERE state IN ('started', 'sent', 'look', 'refused', 'appealed');
      CREATE TABLE survey_decisions (
        id        bigserial   PRIMARY KEY,
        survey_id text        NOT NULL,
        take_id   text,
        did       text        NOT NULL CHECK (did IN ('approve', 'decline', 'stop', 'pay', 'refuse')),
        reason    text,
        note      text,
        by_id     text        REFERENCES users (id),
        at        timestamptz NOT NULL
      );
      -- YuhInsights Trends paid by the month for one business, and what it shows: an order and a direction, never a number.
      CREATE TABLE insight_trends (
        org_id   text        PRIMARY KEY REFERENCES orgs (id) ON DELETE CASCADE,
        until    timestamptz NOT NULL,
        order_id text        NOT NULL
      );
      CREATE TABLE insight_trend_rows (
        country text    NOT NULL,
        kind    text    NOT NULL,
        place   integer NOT NULL,
        name    text    NOT NULL,
        level   text    NOT NULL,
        day     date    NOT NULL,
        PRIMARY KEY (country, kind, place)
      );
      -- A survey's one payment is shared by everyone who answered it.
      ALTER TABLE pay_seller_credits DROP CONSTRAINT pay_seller_credits_pkey;
      ALTER TABLE pay_seller_credits ADD PRIMARY KEY (order_id, user_id);
    `,
  },
  {
    id: 'm5_017_bank_claims',
    sql: `
      -- Payments a buyer asked their bank to take back (registers/billing.v1.json claims), as the payment partner tells it.
      CREATE TABLE pay_claims (
        id            text        PRIMARY KEY,
        ref           text        NOT NULL UNIQUE,
        payment_ref   text,
        user_id       text        REFERENCES users (id),
        amount_minor  bigint,
        currency      text,
        state         text        NOT NULL,
        reason        text        NOT NULL,
        asking        boolean     NOT NULL,
        answer_by     timestamptz,
        opened_at     timestamptz NOT NULL,
        answered_at   timestamptz,
        accepted      boolean     NOT NULL DEFAULT false,
        ended         text        CHECK (ended IN ('won', 'lost')),
        ended_at      timestamptz,
        part          boolean     NOT NULL DEFAULT false,
        -- A person looked and opened paying again: it no longer counts against its buyer.
        cleared_at    timestamptz,
        environment   text        NOT NULL
      );
      CREATE INDEX pay_claims_open ON pay_claims (opened_at) WHERE ended IS NULL;
      CREATE INDEX pay_claims_payment ON pay_claims (payment_ref);
      CREATE INDEX pay_claims_user ON pay_claims (user_id);
      -- While a bank looks at an order's payment.
      ALTER TABLE pay_orders ADD COLUMN bank_asked_at timestamptz;
      -- What staff did about a claim. Never changed or removed.
      CREATE TABLE pay_claim_looks (
        id        bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        claim_id  text        NOT NULL REFERENCES pay_claims (id),
        did       text        NOT NULL CHECK (did IN ('answer', 'accept', 'won', 'lost', 'open')),
        by_id     text        NOT NULL REFERENCES users (id),
        note      text        NOT NULL,
        at        timestamptz NOT NULL
      );
    `,
  },
  {
    id: 'm5_018_ad_money_told',
    sql: `
      -- When a business was told that its money for ads is almost used, for the email about it.
      ALTER TABLE ad_money ADD COLUMN told_at timestamptz;
    `,
  },
  {
    id: 'm5_019_team_hours',
    sql: `
      -- The business whose team's YuhPub hours a YuhPub uses, kept with it so the count stays when its host leaves.
      ALTER TABLE pub_streams ADD COLUMN org_id text;
      CREATE INDEX pub_streams_org ON pub_streams (org_id, started_at) WHERE org_id IS NOT NULL;
    `,
  },
  {
    id: 'm5_020_shops',
    sql: `
      -- A person's shop: its own words, from the copy a person at YuhShi approved, and whether it is on yuhshi.com.
      CREATE TABLE shops (
        user_id text PRIMARY KEY REFERENCES users (id),
        code text NOT NULL UNIQUE,
        draft jsonb NOT NULL,
        live jsonb,
        state text NOT NULL DEFAULT 'waiting',
        reason text,
        on_site boolean NOT NULL DEFAULT false,
        sent_at timestamptz,
        decided_at timestamptz,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL
      );
      CREATE INDEX shops_waiting ON shops (sent_at) WHERE state = 'waiting';
      CREATE TABLE shop_decisions (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        shop_code text NOT NULL,
        did text NOT NULL,
        reason text,
        by_id text,
        at timestamptz NOT NULL
      );
    `,
  },
  {
    id: 'm5_021_yuhpartners',
    sql: `
      -- YuhPartners: who asked to be one, for which programme, and what a person at YuhShi said.
      CREATE TABLE partners (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users (id),
        programme text NOT NULL CHECK (programme IN ('affiliate', 'reseller', 'integration')),
        org_id text,
        code text NOT NULL UNIQUE,
        words text NOT NULL,
        state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'in', 'declined', 'paused', 'ended')),
        reason text,
        note text,
        rules_at timestamptz NOT NULL,
        sent_at timestamptz NOT NULL,
        decided_at timestamptz,
        updated_at timestamptz NOT NULL,
        UNIQUE (user_id, programme)
      );
      CREATE INDEX partners_waiting ON partners (sent_at) WHERE state = 'waiting';
      -- The link someone chose to come through, until their first payment or its last day.
      CREATE TABLE partner_links (
        user_id text PRIMARY KEY REFERENCES users (id),
        place_id text NOT NULL,
        opened_at timestamptz NOT NULL
      );
      CREATE INDEX partner_links_partner ON partner_links (place_id);
      -- Whose payments count for whom, from the first one: a person's YuhPass, or a business. until: null for as long as they stay.
      CREATE TABLE partner_customers (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id text UNIQUE REFERENCES users (id),
        org_id text UNIQUE,
        place_id text NOT NULL,
        first_at timestamptz NOT NULL,
        until timestamptz,
        ended_at timestamptz,
        CHECK ((user_id IS NULL) <> (org_id IS NULL))
      );
      CREATE INDEX partner_customers_partner ON partner_customers (place_id);
      -- A share of one payment. A payment for ads has one for each month something of it was used.
      CREATE TABLE partner_shares (
        order_id text NOT NULL REFERENCES pay_orders (id),
        part text NOT NULL,
        place_id text NOT NULL,
        user_id text NOT NULL REFERENCES users (id),
        base_minor integer NOT NULL CHECK (base_minor > 0),
        amount_minor integer NOT NULL CHECK (amount_minor >= 0),
        state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'added', 'dropped')),
        due_at timestamptz NOT NULL,
        added_at timestamptz,
        PRIMARY KEY (order_id, part)
      );
      CREATE INDEX partner_shares_due ON partner_shares (due_at) WHERE state = 'waiting';
      CREATE INDEX partner_shares_partner ON partner_shares (place_id, added_at);
      CREATE TABLE partner_decisions (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        place_id text NOT NULL,
        did text NOT NULL,
        reason text,
        by_id text,
        at timestamptz NOT NULL
      );
      -- One payment can give one person several parts: a partner's share for each month of an advertiser's money.
      ALTER TABLE pay_seller_credits ADD COLUMN part text NOT NULL DEFAULT '';
      ALTER TABLE pay_seller_credits DROP CONSTRAINT pay_seller_credits_pkey;
      ALTER TABLE pay_seller_credits ADD PRIMARY KEY (order_id, user_id, part);
    `,
  },
  {
    id: 'm5_022_yuhdev',
    sql: `
      -- YuhDev (registers/yuhdev.v1.json): someone's own account, or a business's (org_id). What the month used, and what is left of paid steps.
      CREATE TABLE dev_accounts (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users (id),
        org_id text UNIQUE,
        what text NOT NULL,
        rules_at timestamptz NOT NULL,
        month text NOT NULL,
        calls integer NOT NULL DEFAULT 0,
        chars integer NOT NULL DEFAULT 0,
        minute timestamptz,
        minute_n integer NOT NULL DEFAULT 0,
        calls_left integer NOT NULL DEFAULT 0 CHECK (calls_left >= 0),
        chars_left integer NOT NULL DEFAULT 0 CHECK (chars_left >= 0),
        pro_until timestamptz,
        pro_order text,
        near_month text,
        out_month text,
        off_at timestamptz,
        off_reason text,
        off_note text,
        created_at timestamptz NOT NULL
      );
      CREATE UNIQUE INDEX dev_accounts_own ON dev_accounts (user_id) WHERE org_id IS NULL;
      -- Only a key's fingerprint is kept.
      CREATE TABLE dev_keys (
        id text PRIMARY KEY,
        account_id text NOT NULL REFERENCES dev_accounts (id) ON DELETE CASCADE,
        name text NOT NULL,
        test boolean NOT NULL,
        hash text NOT NULL UNIQUE,
        last4 text NOT NULL,
        made_by text,
        created_at timestamptz NOT NULL,
        used_on date
      );
      CREATE INDEX dev_keys_account ON dev_keys (account_id);
      -- Added before, used after; what isn't used can go back.
      CREATE TABLE dev_money (
        order_id text PRIMARY KEY REFERENCES pay_orders (id),
        account_id text NOT NULL,
        user_id text NOT NULL REFERENCES users (id),
        paid_cents integer NOT NULL CHECK (paid_cents > 0),
        left_milli bigint NOT NULL CHECK (left_milli >= 0),
        posted_cents integer NOT NULL DEFAULT 0,
        back_cents integer NOT NULL DEFAULT 0,
        at timestamptz NOT NULL
      );
      CREATE INDEX dev_money_account ON dev_money (account_id, at);
      CREATE TABLE dev_days (
        account_id text NOT NULL REFERENCES dev_accounts (id) ON DELETE CASCADE,
        day date NOT NULL,
        calls integer NOT NULL DEFAULT 0,
        chars integer NOT NULL DEFAULT 0,
        milli bigint NOT NULL DEFAULT 0,
        PRIMARY KEY (account_id, day)
      );
      CREATE TABLE dev_decisions (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        account_id text NOT NULL,
        did text NOT NULL CHECK (did IN ('off', 'on')),
        reason text,
        by_id text,
        at timestamptz NOT NULL
      );
    `,
  },
  {
    // Open roles and newsroom stories on yuhshi.com (registers/company-pages.v1.json).
    id: 'm5_023_company_pages',
    sql: `
      CREATE TABLE company_pages (
        id text PRIMARY KEY,
        kind text NOT NULL CHECK (kind IN ('role', 'story')),
        slug text,
        draft jsonb NOT NULL,
        live jsonb,
        state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'review', 'approved')),
        writers text[] NOT NULL,
        sent_by text,
        shown_at timestamptz,
        changed_at timestamptz,
        down_at timestamptz,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        UNIQUE (kind, slug)
      );
      CREATE TABLE company_page_steps (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        page_id text NOT NULL,
        title text NOT NULL,
        did text NOT NULL CHECK (did IN ('send', 'approve', 'return', 'take-down', 'delete')),
        note text,
        by_id text NOT NULL,
        at timestamptz NOT NULL
      );
      CREATE INDEX company_page_steps_at ON company_page_steps (at DESC);
    `,
  },
  {
    // YuhAds like Facebook's, YuhShi's own way (owner, 2026-12-25: "Approved", "All Ads formats from day 1"): campaigns,
    // ad sets and ads; carousel cards and collection items; one photo in every shape; lead forms; conversations with the
    // business; saved ads; results by place; A/B tests; in-stream ads in long videos, with the creator's share.
    id: 'm5_024_ads_more_ways',
    sql: `
      CREATE TABLE ad_campaigns (
        id          text        PRIMARY KEY,
        org_id      text        NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        name        text        NOT NULL,
        goal        text        NOT NULL CHECK (goal IN ('awareness', 'traffic', 'engagement', 'leads', 'installs', 'sales')),
        daily_cents integer     CHECK (daily_cents IS NULL OR daily_cents > 0),
        paused      boolean     NOT NULL DEFAULT false,
        created_at  timestamptz NOT NULL,
        updated_at  timestamptz NOT NULL
      );
      CREATE INDEX ad_campaigns_org ON ad_campaigns (org_id, created_at);
      CREATE TABLE ad_sets (
        id          text        PRIMARY KEY,
        campaign_id text        NOT NULL REFERENCES ad_campaigns (id) ON DELETE CASCADE,
        name        text        NOT NULL,
        created_at  timestamptz NOT NULL
      );
      ALTER TABLE ads DROP CONSTRAINT IF EXISTS ads_pay_by_check;
      ALTER TABLE ads ADD CONSTRAINT ads_pay_by_check CHECK (pay_by IN ('views', 'clicks', 'done', 'leads', 'messages'));
      ALTER TABLE ads ADD COLUMN campaign_id text REFERENCES ad_campaigns (id) ON DELETE SET NULL;
      ALTER TABLE ads ADD COLUMN set_id text REFERENCES ad_sets (id) ON DELETE SET NULL;
      ALTER TABLE ads ADD COLUMN places text[] NOT NULL DEFAULT '{}';
      ALTER TABLE ads ADD COLUMN days smallint[] NOT NULL DEFAULT '{}';
      ALTER TABLE ads ADD COLUMN hours smallint[] NOT NULL DEFAULT '{}';
      ALTER TABLE ads ADD COLUMN cap smallint NOT NULL DEFAULT 3;
      ALTER TABLE ads ADD COLUMN avoid text[] NOT NULL DEFAULT '{}';
      ALTER TABLE ads ADD COLUMN test_of text REFERENCES ads (id) ON DELETE SET NULL;
      ALTER TABLE ads ADD COLUMN test_keep boolean NOT NULL DEFAULT false;
      ALTER TABLE ads ADD COLUMN test_won text;
      ALTER TABLE ads ADD COLUMN button text;
      ALTER TABLE ads ADD COLUMN fields text[] NOT NULL DEFAULT '{}';
      ALTER TABLE ads ADD COLUMN questions jsonb NOT NULL DEFAULT '[]';
      ALTER TABLE ads ADD COLUMN privacy_url text;
      CREATE INDEX ads_set ON ads (set_id);
      -- Carousel cards, collection items and slideshow photos, in their order.
      CREATE TABLE ad_cards (
        id          text        PRIMARY KEY,
        ad_id       text        NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        n           smallint    NOT NULL,
        headline    text        NOT NULL DEFAULT '',
        thing_kind  text,
        thing_id    text,
        link        text,
        created_at  timestamptz NOT NULL,
        UNIQUE (ad_id, n)
      );
      -- Which shape each of an ad's pictures is (one photo, every shape), and for which card.
      CREATE TABLE ad_pictures (
        photo_id    text        PRIMARY KEY REFERENCES profile_photos (id) ON DELETE CASCADE,
        ad_id       text        NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        card_id     text        REFERENCES ad_cards (id) ON DELETE CASCADE,
        shape       text        NOT NULL
      );
      CREATE INDEX ad_pictures_ad ON ad_pictures (ad_id, card_id, shape);
      -- A lead form someone sent: only what they chose to give, kept 90 days, deleted by them or by the business.
      CREATE TABLE ad_leads (
        id          text        PRIMARY KEY,
        ad_id       text        NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        org_id      text        NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id     text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        answers     jsonb       NOT NULL,
        at          timestamptz NOT NULL,
        UNIQUE (ad_id, user_id)
      );
      CREATE INDEX ad_leads_org ON ad_leads (org_id, at);
      -- The rest of a conversation started with Ask the business or a message ad.
      CREATE TABLE ad_ask_lines (
        id          text        PRIMARY KEY,
        ask_id      text        NOT NULL REFERENCES ad_asks (id) ON DELETE CASCADE,
        by_business boolean     NOT NULL,
        user_id     text        REFERENCES users (id) ON DELETE SET NULL,
        words       text        NOT NULL,
        at          timestamptz NOT NULL
      );
      CREATE INDEX ad_ask_lines_ask ON ad_ask_lines (ask_id, at);
      ALTER TABLE ad_asks ADD COLUMN country text;
      ALTER TABLE ad_asks ADD COLUMN last_at timestamptz;
      ALTER TABLE ad_asks ADD COLUMN seen_by_asker boolean NOT NULL DEFAULT true;
      CREATE TABLE ad_saved (
        user_id     text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        ad_id       text        NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        at          timestamptz NOT NULL,
        PRIMARY KEY (user_id, ad_id)
      );
      ALTER TABLE ad_days ADD COLUMN leads integer NOT NULL DEFAULT 0;
      ALTER TABLE ad_days ADD COLUMN messages integer NOT NULL DEFAULT 0;
      ALTER TABLE ad_days ADD COLUMN installs integer NOT NULL DEFAULT 0;
      CREATE TABLE ad_place_days (
        ad_id       text        NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        day         date        NOT NULL,
        place       text        NOT NULL,
        views       integer     NOT NULL DEFAULT 0,
        clicks      integer     NOT NULL DEFAULT 0,
        PRIMARY KEY (ad_id, day, place)
      );
      ALTER TABLE ad_shows ADD COLUMN place text;
      ALTER TABLE ad_shows ADD COLUMN host_video text;
      ALTER TABLE ad_shows ADD COLUMN creator_id text;
      -- In-stream: the creator switched ads on for this video, and at which moment (null: halfway).
      ALTER TABLE video_posts ADD COLUMN ads_in boolean NOT NULL DEFAULT false;
      ALTER TABLE video_posts ADD COLUMN ads_at integer;
      -- What in-stream ads earned a creator, by the business's payment it came from, for each month.
      CREATE TABLE ad_earnings (
        creator_id  text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        order_id    text        NOT NULL REFERENCES pay_orders (id),
        month       date        NOT NULL,
        milli       bigint      NOT NULL DEFAULT 0,
        credited    boolean     NOT NULL DEFAULT false,
        PRIMARY KEY (creator_id, order_id, month)
      );
    `,
  },
  {
    // YuhAddon Storage and YuhAddon Gift Pass (registers/kept-files.v1.json, registers/gift-pass.v1.json): how big a kept
    // replay or recording is, and every YuhPass given to someone else.
    id: 'm5_025_storage_and_gift_pass',
    sql: `
      ALTER TABLE pub_streams ADD COLUMN replay_bytes bigint;
      ALTER TABLE yuh_events ADD COLUMN recording_bytes bigint;
      CREATE TABLE gift_passes (
        order_id     text        PRIMARY KEY REFERENCES pay_orders (id),
        giver_id     text        NOT NULL REFERENCES users (id),
        receiver_id  text        NOT NULL REFERENCES users (id),
        tier         text        NOT NULL CHECK (tier IN ('plus', 'pro', 'max')),
        period       text        NOT NULL CHECK (period IN ('monthly', 'yearly')),
        state        text        NOT NULL CHECK (state IN ('waiting', 'used', 'no', 'back')),
        at           timestamptz NOT NULL,
        open_until   timestamptz NOT NULL,
        ended_at     timestamptz
      );
      CREATE INDEX gift_passes_giver ON gift_passes (giver_id, at);
      CREATE INDEX gift_passes_receiver ON gift_passes (receiver_id, at);
      CREATE INDEX gift_passes_waiting ON gift_passes (open_until) WHERE state = 'waiting';
    `,
  },
  {
    // The staff page with growth, costs and safety (registers/control.v1.json): totals a day by country, never who.
    id: 'm5_026_control',
    sql: `
      -- The last day someone used YuhShi; earlier days are not kept.
      ALTER TABLE users ADD COLUMN active_on date;
      CREATE TABLE control_days (
        day     date   NOT NULL,
        -- Empty: it can't be put on one country.
        country text   NOT NULL DEFAULT '',
        who     text   NOT NULL CHECK (who IN ('free', 'paid', 'shared')),
        thing   text   NOT NULL,
        amount  bigint NOT NULL,
        PRIMARY KEY (day, country, who, thing)
      );
      -- The price of one unit, and what a Free member may cost, as staff set them; the newest counts from its day on.
      CREATE TABLE control_prices (
        id    bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        thing text        NOT NULL,
        usd   numeric     NOT NULL CHECK (usd >= 0),
        note  text        NOT NULL,
        by_id text        NOT NULL REFERENCES users (id),
        at    timestamptz NOT NULL
      );
      CREATE TABLE control_budgets (
        id    bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        place text        NOT NULL,
        usd   numeric     NOT NULL CHECK (usd >= 0),
        note  text        NOT NULL,
        by_id text        NOT NULL REFERENCES users (id),
        at    timestamptz NOT NULL
      );
      -- What the bills really said.
      CREATE TABLE control_bills (
        id         text        PRIMARY KEY,
        month      date        NOT NULL,
        name       text        NOT NULL,
        usd_minor  bigint      NOT NULL CHECK (usd_minor > 0),
        by_id      text        NOT NULL REFERENCES users (id),
        at         timestamptz NOT NULL,
        removed_at timestamptz,
        removed_by text        REFERENCES users (id)
      );
      -- Countries over their budget this month.
      CREATE TABLE control_nets (
        country text        PRIMARY KEY,
        month   date        NOT NULL,
        step    integer     NOT NULL,
        since   timestamptz NOT NULL
      );
      -- Only while a country is over its budget: how much someone had translated that day. Gone the next day.
      CREATE TABLE control_use (
        user_id    text    NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        day        date    NOT NULL,
        characters integer NOT NULL,
        PRIMARY KEY (user_id, day)
      );
    `,
  },
  {
    // Bring it to people (registers/ads.v1.json bring, areas, second).
    id: 'm5_027_ads_bring',
    sql: `
      -- One ad over several formats: its campaign holds the shared amount and what it brings to people.
      ALTER TABLE ad_campaigns ADD COLUMN bring_kind text;
      ALTER TABLE ad_campaigns ADD COLUMN bring_thing text;
      ALTER TABLE ads ADD COLUMN bring_id text;
      CREATE INDEX ads_bring ON ads (bring_id) WHERE bring_id IS NOT NULL;
      -- How often an area could show an ad, and did: totals only. Spread over slots so busy areas don't wait for one row.
      CREATE TABLE ad_area_days (
        day         date        NOT NULL,
        place       text        NOT NULL,
        slot        smallint    NOT NULL,
        could       bigint      NOT NULL DEFAULT 0,
        shown       bigint      NOT NULL DEFAULT 0,
        PRIMARY KEY (day, place, slot)
      );
      -- A second person for a big daily amount: a business's own choice. No row: never switched on.
      CREATE TABLE ad_second (
        org_id      text        PRIMARY KEY REFERENCES orgs (id) ON DELETE CASCADE,
        from_cents  integer     CHECK (from_cents IS NULL OR from_cents > 0),
        ok_cents    integer,
        ok_by       text,
        ask_cents   integer,
        ask_by      text,
        ask_at      timestamptz,
        raisers     text[]      NOT NULL DEFAULT '{}'
      );
    `,
  },
  {
    // Gift Circles, thank-you notes and the album of thanks (registers/gift-circles.v1.json).
    id: 'm5_028_gift_circles',
    sql: `
      CREATE TABLE gift_circles (
        id           text        PRIMARY KEY,
        starter_id   text        NOT NULL REFERENCES users (id),
        receiver_id  text        NOT NULL REFERENCES users (id),
        gift_id      text        NOT NULL,
        reason       text        NOT NULL,
        parts        integer     NOT NULL CHECK (parts > 1),
        state        text        NOT NULL CHECK (state IN ('open', 'given', 'ended')),
        at           timestamptz NOT NULL,
        ends_at      timestamptz NOT NULL,
        done_at      timestamptz,
        CHECK (starter_id <> receiver_id)
      );
      CREATE INDEX gift_circles_open ON gift_circles (ends_at) WHERE state = 'open';
      CREATE TABLE gift_circle_people (
        circle_id    text        NOT NULL REFERENCES gift_circles (id) ON DELETE CASCADE,
        user_id      text        NOT NULL REFERENCES users (id),
        state        text        NOT NULL CHECK (state IN ('asked', 'in', 'no')),
        at           timestamptz NOT NULL,
        in_at        timestamptz,
        PRIMARY KEY (circle_id, user_id)
      );
      CREATE INDEX gift_circle_people_user ON gift_circle_people (user_id, at);
      -- What someone put in. Only they ever see it. Paid with YuhPoints, or with money (its lot).
      CREATE TABLE gift_circle_parts (
        id            text        PRIMARY KEY,
        circle_id     text        NOT NULL REFERENCES gift_circles (id) ON DELETE CASCADE,
        user_id       text        NOT NULL REFERENCES users (id),
        parts         integer     NOT NULL CHECK (parts > 0),
        lot_id        text        UNIQUE REFERENCES gift_lots (order_id),
        from_spending integer     NOT NULL DEFAULT 0,
        from_cashable integer     NOT NULL DEFAULT 0,
        value_minor   integer     NOT NULL DEFAULT 0,
        state         text        NOT NULL CHECK (state IN ('in', 'given', 'back')),
        at            timestamptz NOT NULL
      );
      CREATE INDEX gift_circle_parts_circle ON gift_circle_parts (circle_id);
      ALTER TABLE gift_lots ADD COLUMN circle_id text REFERENCES gift_circles (id);
      ALTER TABLE gifts_given ADD COLUMN circle_id text REFERENCES gift_circles (id);
      -- A written thank-you for a gift (its circle, or its sending), and what someone took out of their album.
      CREATE TABLE gift_thanks (
        id           text        PRIMARY KEY,
        moment       text        NOT NULL,
        writer_id    text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        words        text        NOT NULL,
        at           timestamptz NOT NULL,
        UNIQUE (moment, writer_id)
      );
      CREATE TABLE gift_album_out (
        user_id      text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        moment       text        NOT NULL,
        PRIMARY KEY (user_id, moment)
      );
    `,
  },
  {
    // YuhAddon Certificate (registers/certificates.v1.json). What it says is written down when it is made, so nothing
    // here points at the course or its teacher's account.
    id: 'm5_029_certificates',
    sql: `
      ALTER TABLE learn_lessons ADD COLUMN teaches text;
      CREATE INDEX learn_lessons_teaches ON learn_lessons (teaches) WHERE teaches IS NOT NULL;
      CREATE TABLE certificates (
        id           text        PRIMARY KEY,
        user_id      text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        kind         text        NOT NULL,
        -- The YuhCourse's id, or "sw:20" for 20 hours of Swahili.
        item         text        NOT NULL,
        state        text        NOT NULL DEFAULT 'draft',
        name         text        NOT NULL,
        name_fixes   integer     NOT NULL DEFAULT 0,
        code         text        UNIQUE,
        shown        boolean     NOT NULL DEFAULT true,
        title        text,
        teacher_name text,
        language     text,
        hours        integer,
        lessons      integer,
        seconds      integer,
        finished_at  timestamptz NOT NULL,
        order_id     text,
        made_at      timestamptz,
        created_at   timestamptz NOT NULL
      );
      CREATE UNIQUE INDEX certificates_once ON certificates (user_id, kind, item) WHERE state <> 'ended';
    `,
  },
  {
    // Finding talent (registers/talent.v1.json) and user tests, which are surveys with something to try.
    id: 'm5_030_talent_and_tests',
    sql: `
      CREATE TABLE talent_projects (
        id          text        PRIMARY KEY,
        org_id      text        REFERENCES orgs (id) ON DELETE SET NULL,
        maker_id    text        REFERENCES users (id),
        brand       text        NOT NULL,
        title       text        NOT NULL DEFAULT '',
        brief       text        NOT NULL DEFAULT '',
        lang        text        NOT NULL,
        category    text        NOT NULL,
        languages   text[]      NOT NULL DEFAULT '{}',
        people      integer     NOT NULL,
        budget      integer     NOT NULL,
        wanted_days integer,
        open_days   integer     NOT NULL,
        state       text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'team', 'declined', 'open', 'closed', 'gone')),
        reason      text,
        note        text,
        sent_at     timestamptz,
        decided_at  timestamptz,
        opened_at   timestamptz,
        closes_at   timestamptz,
        closed_at   timestamptz,
        created_at  timestamptz NOT NULL,
        updated_at  timestamptz NOT NULL
      );
      CREATE INDEX talent_projects_org ON talent_projects (org_id, created_at);
      CREATE INDEX talent_projects_open ON talent_projects (opened_at) WHERE state = 'open';
      CREATE INDEX talent_projects_team ON talent_projects (sent_at) WHERE state = 'team';
      CREATE INDEX talent_projects_maker ON talent_projects (maker_id);
      -- One person's answer to a project, with the YuhWork service it stands for. Deleted some time after the project ends.
      CREATE TABLE talent_answers (
        id          text        PRIMARY KEY,
        project_id  text        NOT NULL REFERENCES talent_projects (id),
        user_id     text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        service_id  text        NOT NULL REFERENCES work_services (id) ON DELETE CASCADE,
        words       text        NOT NULL,
        state       text        NOT NULL DEFAULT 'sent' CHECK (state IN ('sent', 'asked', 'no', 'closed', 'withdrawn')),
        job_id      text        REFERENCES work_jobs (id) ON DELETE SET NULL,
        is_new      boolean     NOT NULL DEFAULT true,
        created_at  timestamptz NOT NULL,
        moved_at    timestamptz NOT NULL,
        UNIQUE (project_id, user_id)
      );
      CREATE INDEX talent_answers_user ON talent_answers (user_id, moved_at);
      CREATE INDEX talent_answers_service ON talent_answers (service_id);
      CREATE TABLE talent_decisions (
        id         bigserial   PRIMARY KEY,
        project_id text        NOT NULL,
        did        text        NOT NULL CHECK (did IN ('approve', 'decline', 'stop')),
        reason     text,
        note       text,
        by_id      text        REFERENCES users (id),
        at         timestamptz NOT NULL
      );
      ALTER TABLE surveys ADD COLUMN kind text NOT NULL DEFAULT 'survey' CHECK (kind IN ('survey', 'test'));
      ALTER TABLE surveys ADD COLUMN address text;
      ALTER TABLE surveys ADD COLUMN pictures text[] NOT NULL DEFAULT '{}';
      CREATE TABLE survey_pictures (
        id          text        PRIMARY KEY,
        survey_id   text        NOT NULL REFERENCES surveys (id),
        status      text        NOT NULL CHECK (status IN ('checking', 'shown', 'held', 'refused', 'escalated')),
        reason      text,
        storage_key text        NOT NULL,
        sizes       text        NOT NULL,
        width       integer     NOT NULL,
        height      integer     NOT NULL,
        created_at  timestamptz NOT NULL
      );
      CREATE INDEX survey_pictures_survey ON survey_pictures (survey_id);
      CREATE INDEX survey_pictures_checking ON survey_pictures (created_at) WHERE status = 'checking';
    `,
  },
  {
    id: 'm5_031_portfolios',
    sql: `
      -- Portfolios: a page of someone's best work, chosen by them piece by piece (registers/portfolios.v1.json).
      CREATE TABLE portfolios (
        user_id    text        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        line       text        NOT NULL DEFAULT '',
        about      text        NOT NULL DEFAULT '',
        kinds      text[]      NOT NULL DEFAULT '{}',
        audience   text        NOT NULL DEFAULT 'me' CHECK (audience IN ('me', 'connected', 'everyone')),
        on_site    boolean     NOT NULL DEFAULT false,
        -- Its line and about were taken down by a person at YuhShi, and why.
        words_off  text,
        decided_at timestamptz,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL
      );
      CREATE TABLE portfolio_pieces (
        id         text        PRIMARY KEY,
        user_id    text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        title      text        NOT NULL,
        about      text        NOT NULL DEFAULT '',
        part       text        NOT NULL DEFAULT '',
        year       integer,
        thing_kind text        CHECK (thing_kind IN ('video', 'listing', 'app', 'service', 'course')),
        thing_id   text,
        pictures   text[]      NOT NULL DEFAULT '{}',
        place      integer     NOT NULL,
        off_reason text,
        decided_at timestamptz,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL
      );
      CREATE INDEX portfolio_pieces_user ON portfolio_pieces (user_id, place);
      CREATE UNIQUE INDEX portfolio_pieces_thing ON portfolio_pieces (user_id, thing_kind, thing_id) WHERE thing_id IS NOT NULL;
      CREATE TABLE portfolio_pictures (
        id          text        PRIMARY KEY,
        piece_id    text        NOT NULL,
        user_id     text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        status      text        NOT NULL CHECK (status IN ('checking', 'shown', 'held', 'refused', 'escalated')),
        reason      text,
        storage_key text        NOT NULL,
        sizes       text        NOT NULL,
        width       integer     NOT NULL,
        height      integer     NOT NULL,
        created_at  timestamptz NOT NULL
      );
      CREATE INDEX portfolio_pictures_piece ON portfolio_pictures (piece_id);
      CREATE INDEX portfolio_pictures_waiting ON portfolio_pictures (created_at) WHERE status IN ('checking', 'held');
      CREATE TABLE portfolio_decisions (
        id      bigserial   PRIMARY KEY,
        subject text        NOT NULL,
        did     text        NOT NULL CHECK (did IN ('keep', 'take-down', 'show-picture', 'refuse-picture')),
        reason  text,
        by_id   text        REFERENCES users (id),
        at      timestamptz NOT NULL
      );
    `,
  },
  {
    id: 'm5_032_tutoring',
    sql: `
      -- Tutoring: one-to-one lessons at the times a tutor is free (registers/tutoring.v1.json).
      CREATE TABLE tutor_weeks (
        user_id    text        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        zone       text        NOT NULL,
        week       jsonb       NOT NULL DEFAULT '[]',
        -- A break: nothing new can be booked; what was agreed goes on.
        paused     boolean     NOT NULL DEFAULT false,
        updated_at timestamptz NOT NULL
      );
      CREATE TABLE tutor_offers (
        id          text        PRIMARY KEY,
        tutor_id    text        NOT NULL REFERENCES users (id),
        title       text        NOT NULL,
        about       text        NOT NULL DEFAULT '',
        subject     text        NOT NULL,
        level       text        NOT NULL,
        teaches     text,
        speaks      text[]      NOT NULL,
        minutes     integer     NOT NULL,
        price_cents integer,
        first_free  boolean     NOT NULL DEFAULT false,
        audience    text        NOT NULL CHECK (audience IN ('keep-ups', 'public')),
        created_at  timestamptz NOT NULL,
        updated_at  timestamptz NOT NULL,
        closed_at   timestamptz
      );
      CREATE INDEX tutor_offers_tutor ON tutor_offers (tutor_id) WHERE closed_at IS NULL;
      CREATE INDEX tutor_offers_subject ON tutor_offers (subject) WHERE closed_at IS NULL;
      CREATE TABLE tutor_lessons (
        id           text        PRIMARY KEY,
        offer_id     text        NOT NULL REFERENCES tutor_offers (id),
        tutor_id     text        NOT NULL REFERENCES users (id),
        learner_id   text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        minutes      integer     NOT NULL,
        starts_at    timestamptz NOT NULL,
        wish         text        NOT NULL DEFAULT '',
        after        text,
        -- Kept for the learner while they pay; booked once it is theirs.
        held_until   timestamptz,
        booked_at    timestamptz,
        order_id     text,
        back_until   timestamptz,
        reminded     text[]      NOT NULL DEFAULT '{}',
        started_at   timestamptz,
        ended_at     timestamptz,
        cancelled_at timestamptz,
        cancelled_by text        CHECK (cancelled_by IN ('tutor', 'learner', 'yuhshi')),
        created_at   timestamptz NOT NULL
      );
      CREATE INDEX tutor_lessons_tutor ON tutor_lessons (tutor_id, starts_at);
      CREATE INDEX tutor_lessons_learner ON tutor_lessons (learner_id, starts_at);
      CREATE INDEX tutor_lessons_order ON tutor_lessons (order_id) WHERE order_id IS NOT NULL;
      CREATE TABLE tutor_lesson_people (
        lesson_id  text        NOT NULL REFERENCES tutor_lessons (id) ON DELETE CASCADE,
        user_id    text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        joined_at  timestamptz,
        left_at    timestamptz,
        on_stage   boolean     NOT NULL DEFAULT false,
        invited_at timestamptz,
        hand_at    timestamptz,
        removed_at timestamptz,
        PRIMARY KEY (lesson_id, user_id)
      );
    `,
  },
  {
    // YuhAds, where and when (registers/ads.v1.json where, chances, choices).
    id: 'm5_033_ads_where',
    sql: `
      ALTER TABLE ads ADD COLUMN countries_out text[] NOT NULL DEFAULT '{}';
      ALTER TABLE ads ADD COLUMN towns text[] NOT NULL DEFAULT '{}';
      ALTER TABLE ads ADD COLUMN devices text[] NOT NULL DEFAULT '{}';
      -- Where and when, saved under a name for all of a business's ads.
      CREATE TABLE ad_choices (
        id          text        PRIMARY KEY,
        org_id      text        NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        name        text        NOT NULL,
        what        jsonb       NOT NULL,
        created_at  timestamptz NOT NULL,
        updated_at  timestamptz NOT NULL
      );
      CREATE INDEX ad_choices_org ON ad_choices (org_id, created_at);
      ALTER TABLE ads ADD COLUMN choice_id text REFERENCES ad_choices (id) ON DELETE SET NULL;
      CREATE INDEX ads_choice ON ads (choice_id) WHERE choice_id IS NOT NULL;
      -- Chances to be seen: how often an area could show an ad, by one thing at a time. Totals only, never two things together.
      CREATE TABLE ad_chance_days (
        day         date        NOT NULL,
        place       text        NOT NULL,
        kind        text        NOT NULL,
        key         text        NOT NULL,
        slot        smallint    NOT NULL,
        could       bigint      NOT NULL DEFAULT 0,
        PRIMARY KEY (day, place, kind, key, slot)
      );
    `,
  },
  {
    // YuhAds, goals and money (registers/ads.v1.json goals, ways, learning, gather, left).
    id: 'm5_034_ads_money_ways',
    sql: `
      ALTER TABLE ad_campaigns DROP CONSTRAINT IF EXISTS ad_campaigns_goal_check;
      ALTER TABLE ad_campaigns ADD CONSTRAINT ad_campaigns_goal_check CHECK (goal IN ('awareness', 'watched', 'traffic', 'engagement', 'questions', 'leads', 'sales', 'tickets', 'courses', 'installs'));
      ALTER TABLE ads ADD COLUMN bid_way text NOT NULL DEFAULT 'cap' CHECK (bid_way IN ('most', 'cap', 'target'));
      ALTER TABLE ads ADD COLUMN target_cents integer CHECK (target_cents > 0);
      -- What the ad had when its target was set: the average is kept from there.
      ALTER TABLE ads ADD COLUMN base_milli bigint NOT NULL DEFAULT 0;
      ALTER TABLE ads ADD COLUMN base_units bigint NOT NULL DEFAULT 0;
      ALTER TABLE ads ADD COLUMN base_results bigint NOT NULL DEFAULT 0;
      -- When it was approved or something big last changed, and the views it had then: the learning starts from there.
      ALTER TABLE ads ADD COLUMN learn_at timestamptz;
      ALTER TABLE ads ADD COLUMN learn_views bigint NOT NULL DEFAULT 0;
      -- Higher amounts that wait until the day changes.
      ALTER TABLE ads ADD COLUMN later jsonb;
      ALTER TABLE ads ADD COLUMN later_on date;
      CREATE INDEX ads_later ON ads (later_on) WHERE later IS NOT NULL;
      -- What one result costs the business, and brings in when it isn't sold in YuhShi. Seen by the owner alone.
      ALTER TABLE ads ADD COLUMN cost_cents integer CHECK (cost_cents >= 0);
      ALTER TABLE ads ADD COLUMN worth_cents integer CHECK (worth_cents >= 0);
      ALTER TABLE ad_days ADD COLUMN watched integer NOT NULL DEFAULT 0;
      ALTER TABLE ad_days ADD COLUMN places integer NOT NULL DEFAULT 0;
      ALTER TABLE ad_days ADD COLUMN sales_cents bigint NOT NULL DEFAULT 0;
      ALTER TABLE ad_shows ADD COLUMN watched_at timestamptz;
      ALTER TABLE ad_shows ADD COLUMN counted_place boolean NOT NULL DEFAULT false;
    `,
  },
  {
    // YuhAds, making (registers/ads.v1.json moreWords, versions, cut, drafts, rights).
    id: 'm5_035_ads_making',
    sql: `
      ALTER TABLE ads ADD COLUMN headlines text[] NOT NULL DEFAULT '{}';
      ALTER TABLE ads ADD COLUMN texts text[] NOT NULL DEFAULT '{}';
      ALTER TABLE ads ADD COLUMN versions jsonb NOT NULL DEFAULT '[]';
      ALTER TABLE ads ADD COLUMN cut_from integer CHECK (cut_from >= 0);
      ALTER TABLE ads ADD COLUMN cut_seconds integer CHECK (cut_seconds > 0);
      ALTER TABLE ads ADD COLUMN ai_picture boolean NOT NULL DEFAULT false;
      ALTER TABLE ads ADD COLUMN rights jsonb NOT NULL DEFAULT '[]';
      -- The first of its rights to end: the ad never runs after that day.
      ALTER TABLE ads ADD COLUMN rights_until date;
      CREATE INDEX ads_rights ON ads (rights_until) WHERE rights_until IS NOT NULL AND state = 'running';
      ALTER TABLE ad_shows ADD COLUMN pair smallint;
      -- How each pair of headline and text does: totals, nothing about who.
      CREATE TABLE ad_pair_days (
        ad_id  text     NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        day    date     NOT NULL,
        pair   smallint NOT NULL,
        views  integer  NOT NULL DEFAULT 0,
        clicks integer  NOT NULL DEFAULT 0,
        PRIMARY KEY (ad_id, day, pair)
      );
    `,
  },
  {
    // Also live on (registers/live-elsewhere.v1.json): a YuhPub that also goes out on the host's accounts elsewhere.
    id: 'm5_036_live_elsewhere',
    sql: `
      -- One place one YuhPub goes out to. 'sealed' is the address with its key, only while it is live.
      CREATE TABLE pub_outside (
        id          text        PRIMARY KEY,
        stream_id   text        NOT NULL REFERENCES pub_streams (id) ON DELETE CASCADE,
        user_id     text        NOT NULL REFERENCES users (id),
        place       text        NOT NULL,
        name        text        NOT NULL,
        shape       text        NOT NULL CHECK (shape IN ('tall', 'wide')),
        state       text        NOT NULL DEFAULT 'starting' CHECK (state IN ('starting', 'live', 'ended', 'failed')),
        sealed      text,
        host        text,
        remote_id   text,
        link        text,
        egress_id   text,
        problem     text,
        closing_at  timestamptz,
        checked_at  timestamptz,
        created_at  timestamptz NOT NULL,
        live_at     timestamptz,
        ended_at    timestamptz
      );
      CREATE INDEX pub_outside_stream ON pub_outside (stream_id);
      CREATE UNIQUE INDEX pub_outside_once ON pub_outside (stream_id, place) WHERE ended_at IS NULL AND place IN ('youtube', 'facebook');
      CREATE INDEX pub_outside_user ON pub_outside (user_id, created_at DESC);
      CREATE INDEX pub_outside_open ON pub_outside (created_at) WHERE ended_at IS NULL;
      -- Stream addresses someone kept for next time; the key is sealed and never shown again.
      CREATE TABLE pub_outside_saved (
        id          text        PRIMARY KEY,
        user_id     text        NOT NULL REFERENCES users (id),
        kind        text        NOT NULL,
        name        text        NOT NULL,
        shape       text        NOT NULL CHECK (shape IN ('tall', 'wide')),
        host        text        NOT NULL,
        sealed      text        NOT NULL,
        created_at  timestamptz NOT NULL
      );
      CREATE INDEX pub_outside_saved_user ON pub_outside_saved (user_id);
      -- Someone on screen who said yes to being seen and heard outside too, for this live alone.
      ALTER TABLE pub_people ADD COLUMN outside_ok boolean NOT NULL DEFAULT false;
    `,
  },
  {
    // YuhAds: a poll, question or countdown, and a creator's video as an ad (registers/ads.v1.json extra, creators).
    id: 'm5_037_ads_polls_and_creators',
    sql: `
      ALTER TABLE ads ADD COLUMN extra jsonb;
      -- That someone answered, by a code of the ad's own, and what was answered as totals: two tables, so the two can't be put together.
      CREATE TABLE ad_answered (
        ad_id text NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        who   text NOT NULL,
        PRIMARY KEY (ad_id, who)
      );
      CREATE TABLE ad_answers (
        ad_id  text     NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        answer smallint NOT NULL,
        n      integer  NOT NULL DEFAULT 0,
        PRIMARY KEY (ad_id, answer)
      );
      -- A creator's yes to one business using one campaign video in ads, with its last day.
      CREATE TABLE campaign_video_ads (
        video_id    text        PRIMARY KEY REFERENCES video_posts (id) ON DELETE CASCADE,
        place_id    text        NOT NULL REFERENCES campaign_places (id),
        org_id      text        NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        creator_id  text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        state       text        NOT NULL CHECK (state IN ('asked', 'yes', 'no', 'ended')),
        until       date        NOT NULL,
        asked_at    timestamptz NOT NULL,
        answered_at timestamptz
      );
      CREATE INDEX campaign_video_ads_org ON campaign_video_ads (org_id, state);
      CREATE INDEX campaign_video_ads_creator ON campaign_video_ads (creator_id);
      CREATE INDEX ads_video ON ads (video_id) WHERE video_id IS NOT NULL;
    `,
  },
  {
    // YuhAds: looking after running ads (registers/ads.v1.json running).
    id: 'm5_038_ads_running',
    sql: `
      ALTER TABLE ads
        ADD COLUMN practice    boolean     NOT NULL DEFAULT false,
        -- A practice ad that passed its checks; its state stays draft, so nothing can ever show it or take money for it.
        ADD COLUMN practice_at timestamptz,
        -- Finished by someone who makes ads; it waits for the owner or a manager to send it.
        ADD COLUMN ready_at    timestamptz,
        -- How often in a row its page didn't open.
        ADD COLUMN link_fails  smallint    NOT NULL DEFAULT 0;
      CREATE TABLE ad_people (
        org_id  text NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        role    text NOT NULL CHECK (role IN ('make', 'look')),
        PRIMARY KEY (org_id, user_id)
      );
      -- A word or a product taken out of every ad: of one business, or (org_id null, by YuhShi) of all.
      CREATE TABLE ad_stops (
        id         text        PRIMARY KEY,
        org_id     text        REFERENCES orgs (id) ON DELETE CASCADE,
        word       text,
        thing_kind text,
        thing_id   text,
        by_id      text,
        at         timestamptz NOT NULL,
        ended_at   timestamptz,
        ended_by   text,
        CHECK ((word IS NULL) <> (thing_id IS NULL))
      );
      CREATE INDEX ad_stops_on ON ad_stops (org_id) WHERE ended_at IS NULL;
      -- Spending stopped because a new sign-in raised it.
      CREATE TABLE ad_holds (
        org_id     text        PRIMARY KEY REFERENCES orgs (id) ON DELETE CASCADE,
        cents      integer     NOT NULL,
        at         timestamptz NOT NULL
      );
    `,
  },
  {
    // YuhAds, results (registers/ads.v1.json results; YA-37 to YA-44).
    id: 'm5_039_ads_results',
    sql: `
      ALTER TABLE ad_days
        -- How far the video played: started, a quarter, half, three quarters, finished.
        ADD COLUMN v0 integer NOT NULL DEFAULT 0, ADD COLUMN v1 integer NOT NULL DEFAULT 0, ADD COLUMN v2 integer NOT NULL DEFAULT 0, ADD COLUMN v3 integer NOT NULL DEFAULT 0, ADD COLUMN v4 integer NOT NULL DEFAULT 0,
        -- Already taken off sales and places; kept to say how many.
        ADD COLUMN returned integer NOT NULL DEFAULT 0;
      ALTER TABLE ad_shows ADD COLUMN played smallint;
      -- Seen and tapped by one thing at a time. people: who had not seen this ad before, as a number.
      CREATE TABLE ad_by_days (
        ad_id  text    NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        day    date    NOT NULL,
        kind   text    NOT NULL,
        key    text    NOT NULL,
        views  integer NOT NULL DEFAULT 0,
        clicks integer NOT NULL DEFAULT 0,
        people integer NOT NULL DEFAULT 0,
        PRIMARY KEY (ad_id, day, kind, key)
      );
      CREATE INDEX ad_reach_who ON ad_reach (ad_id, who);
      -- What was counted, by a code made with the ad's own key, so a return can be taken off its day; gone after returns.days.
      CREATE TABLE ad_counted (
        ad_id     text NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        kind      text NOT NULL CHECK (kind IN ('sale', 'place')),
        code      text NOT NULL,
        -- What the ad opened then; it may open something else later.
        thing_kind text NOT NULL,
        thing_id  text NOT NULL,
        day       date NOT NULL,
        looked_on date,
        back      boolean NOT NULL DEFAULT false,
        PRIMARY KEY (ad_id, kind, code)
      );
      CREATE INDEX ad_counted_day ON ad_counted (day);
      -- What the business changed on a running ad, by the day; never who.
      CREATE TABLE ad_changes (
        ad_id text NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        day   date NOT NULL,
        what  text NOT NULL,
        PRIMARY KEY (ad_id, day, what)
      );
      -- Did it really help: the countries kept without the ad until to_day.
      CREATE TABLE ad_helps (
        ad_id      text   PRIMARY KEY REFERENCES ads (id) ON DELETE CASCADE,
        org_id     text   NOT NULL,
        thing_kind text   NOT NULL,
        thing_id   text   NOT NULL,
        out        text[] NOT NULL,
        ins        text[] NOT NULL,
        from_at    timestamptz NOT NULL,
        to_at      timestamptz NOT NULL,
        ended_at   timestamptz,
        word       text   CHECK (word IN ('yes', 'no', 'unsure', 'stopped')),
        by_share   real
      );
      CREATE INDEX ad_helps_on ON ad_helps (org_id) WHERE ended_at IS NULL;
      ALTER TABLE ads ADD COLUMN offer text, ADD COLUMN offer_count integer, ADD COLUMN offer_on date;
      CREATE TABLE ad_notes (
        id     text        PRIMARY KEY,
        org_id text        NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        ad_id  text        REFERENCES ads (id) ON DELETE SET NULL,
        format text        NOT NULL,
        about  text        NOT NULL,
        words  text        NOT NULL,
        at     timestamptz NOT NULL
      );
      CREATE INDEX ad_notes_org ON ad_notes (org_id, at);
      -- A report as it was when it was made.
      CREATE TABLE ad_reports (
        id         text        PRIMARY KEY,
        ad_id      text        NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        what       jsonb       NOT NULL,
        made_at    timestamptz NOT NULL,
        code       text        UNIQUE,
        link_until timestamptz
      );
      CREATE INDEX ad_reports_ad ON ad_reports (ad_id, made_at);
    `,
  },
  {
    // The picture checks (registers/image-scan.v1.json scenes, copies) and the Console's Pictures desk.
    id: 'm5_040_picture_checks',
    sql: `
      -- What a check saw in a held picture, for the person who looks, and who decided.
      ALTER TABLE profile_photos ADD COLUMN found text[];
      ALTER TABLE profile_photos ADD COLUMN reviewed_by text REFERENCES users (id) ON DELETE SET NULL;
      ALTER TABLE media_items ADD COLUMN found text[];
      ALTER TABLE media_items ADD COLUMN reviewed_by text REFERENCES users (id) ON DELETE SET NULL;
      -- Fingerprints of shown profile photos and of things for sale: only the fingerprint, never the picture.
      CREATE TABLE picture_prints (
        picture_id text        PRIMARY KEY,
        place      text        NOT NULL,
        used       text        NOT NULL CHECK (used IN ('profile', 'listing')),
        owner_id   text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        print      text        NOT NULL,
        -- Its 16 words, each with its place, so near copies are found without comparing every picture.
        words      integer[]   NOT NULL,
        at         timestamptz NOT NULL
      );
      CREATE INDEX picture_prints_words ON picture_prints USING gin (words);
      CREATE INDEX picture_prints_owner ON picture_prints (owner_id);
    `,
  },
  {
    // End for everyone waits a few seconds, with Undo (registers/calls.v1.json gyuhgo.endForAll).
    id: 'm5_041_end_for_all',
    sql: 'ALTER TABLE go_rooms ADD COLUMN ending_at timestamptz;',
  },
  {
    // The public address of a Public YuhPub: yuhshi.com/live/{code}.
    id: 'm5_042_pub_code',
    sql: `
      ALTER TABLE pub_streams ADD COLUMN code text;
      CREATE UNIQUE INDEX pub_streams_code ON pub_streams (code) WHERE code IS NOT NULL;
    `,
  },
  {
    // A receipt shown to someone else through a secret address that ends by itself (registers/billing.v1.json receipts.link).
    id: 'm5_043_receipt_links',
    sql: `
      CREATE TABLE pay_receipt_links (
        code       text        PRIMARY KEY,
        user_id    text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        receipt_id text        NOT NULL,
        until      timestamptz NOT NULL,
        UNIQUE (user_id, receipt_id)
      );
    `,
  },
  {
    // Reactions in a YuhPub (registers/calls.v1.json reactions): each person's newest one, only while the live is on.
    id: 'm5_044_pub_reactions',
    sql: `
      ALTER TABLE pub_streams ADD COLUMN reactions boolean NOT NULL DEFAULT true;
      ALTER TABLE pub_people ADD COLUMN reaction text;
      ALTER TABLE pub_people ADD COLUMN reacted_at timestamptz;
      CREATE INDEX pub_people_reacted ON pub_people (stream_id, reacted_at) WHERE reacted_at IS NOT NULL;
    `,
  },
  {
    // YuhAds: rules, whole campaigns, more photos, busy days, places worth less, choices for every ad, ready answers and fuller forms (registers/ads.v1.json).
    id: 'm5_046_ads_all',
    sql: `
      ALTER TABLE ad_campaigns ADD COLUMN total_cents integer CHECK (total_cents > 0);
      ALTER TABLE ads
        -- Another amount a day between two days: {from, to, cents}.
        ADD COLUMN busy        jsonb,
        -- A share of its price in some places: {place: 25 | 50 | 75}.
        ADD COLUMN worth       jsonb NOT NULL DEFAULT '{}',
        -- Questions people often ask, with answers: [{q, a}].
        ADD COLUMN ready       jsonb NOT NULL DEFAULT '[]',
        ADD COLUMN form_intro  text  NOT NULL DEFAULT '',
        ADD COLUMN form_thanks text  NOT NULL DEFAULT '';
      -- Which of an ad's photos: 0 is its first.
      ALTER TABLE ad_pictures ADD COLUMN n smallint NOT NULL DEFAULT 0;
      ALTER TABLE ad_shows ADD COLUMN photo smallint;
      CREATE TABLE ad_photo_days (
        ad_id  text     NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        day    date     NOT NULL,
        photo  smallint NOT NULL,
        views  integer  NOT NULL DEFAULT 0,
        clicks integer  NOT NULL DEFAULT 0,
        PRIMARY KEY (ad_id, day, photo)
      );
      CREATE TABLE ad_always (
        org_id        text   PRIMARY KEY REFERENCES orgs (id) ON DELETE CASCADE,
        countries_out text[] NOT NULL DEFAULT '{}',
        avoid         text[] NOT NULL DEFAULT '{}',
        privacy_url   text
      );
      CREATE TABLE ad_rules (
        id          text        PRIMARY KEY,
        org_id      text        NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        -- One campaign, or every ad.
        campaign_id text        REFERENCES ad_campaigns (id) ON DELETE CASCADE,
        whens       text        NOT NULL,
        cents       integer,
        days        smallint    NOT NULL,
        dos         text        NOT NULL,
        most_cents  integer,
        is_on       boolean     NOT NULL DEFAULT true,
        by_id       text,
        at          timestamptz NOT NULL
      );
      CREATE INDEX ad_rules_org ON ad_rules (org_id);
      -- What rules did: once for an ad a day.
      CREATE TABLE ad_rule_done (
        rule_id text    NOT NULL REFERENCES ad_rules (id) ON DELETE CASCADE,
        ad_id   text    NOT NULL REFERENCES ads (id) ON DELETE CASCADE,
        day     date    NOT NULL,
        did     text    NOT NULL,
        was     integer,
        now     integer,
        PRIMARY KEY (rule_id, ad_id, day)
      );
      CREATE INDEX ad_rule_done_ad ON ad_rule_done (ad_id, day);
    `,
  },
];
