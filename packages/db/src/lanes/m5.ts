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
];
