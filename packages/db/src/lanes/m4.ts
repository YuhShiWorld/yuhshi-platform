/**
 * Database changes of build session M4 (YuhLearn and YuhExplore). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.
 * Ids: 'm4_001_what_it_does', 'm4_002_…', in order. A change here may use tables from ../migrations.ts, never
 * another session's. Never edit one that has been merged: add a new one.
 */
export const m4Migrations: Array<{ id: string; sql: string }> = [
  {
    // The pictures of a report could only name a YuhHop or YuhGo call (a rule left from the first version), so a report
    // with pictures from a YuhEvent, a YuhSpace room, a G-YuhGo or a YuhPub failed and was lost. The report itself
    // says what was reported; the pictures only need to belong to it.
    id: 'm4_001_report_evidence',
    sql: 'ALTER TABLE now_evidence DROP CONSTRAINT IF EXISTS now_evidence_call_id_fkey;',
  },
  {
    // YuhLearn (registers/learn.v1.json). A YuhLesson is its video (video_posts, format 'lessons'); this keeps what
    // only learning needs. A YuhStep is a stretch of that one video, so a lesson has one file, one link and one owner.
    id: 'm4_002_yuhlearn',
    sql: `
      CREATE TABLE learn_lessons (
        video_id text PRIMARY KEY REFERENCES video_posts (id),
        subject text NOT NULL,
        level text NOT NULL DEFAULT 'any',
        outcomes jsonb NOT NULL DEFAULT '[]',
        chapters jsonb NOT NULL DEFAULT '[]',
        steps jsonb NOT NULL,
        updated_at timestamptz NOT NULL
      );
      CREATE TABLE learn_progress (
        user_id text NOT NULL REFERENCES users (id),
        lesson_id text NOT NULL REFERENCES video_posts (id),
        at real NOT NULL DEFAULT 0,
        watched jsonb NOT NULL DEFAULT '[]',
        finished_steps integer[] NOT NULL DEFAULT '{}',
        finished_at timestamptz,
        updated_at timestamptz NOT NULL,
        PRIMARY KEY (user_id, lesson_id)
      );
      CREATE INDEX learn_progress_lesson ON learn_progress (lesson_id);
      CREATE TABLE learn_courses (
        id text PRIMARY KEY,
        code text NOT NULL UNIQUE,
        teacher_id text NOT NULL REFERENCES users (id),
        title text NOT NULL,
        about text,
        subject text NOT NULL,
        level text NOT NULL DEFAULT 'any',
        language text,
        outcomes jsonb NOT NULL DEFAULT '[]',
        audience text NOT NULL DEFAULT 'everyone',
        price_cents integer,
        preview_id text REFERENCES video_posts (id),
        status text NOT NULL DEFAULT 'draft',
        approvals text[] NOT NULL DEFAULT '{}',
        reason text,
        opened_at timestamptz,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        deleted_at timestamptz
      );
      CREATE INDEX learn_courses_teacher ON learn_courses (teacher_id) WHERE deleted_at IS NULL;
      CREATE INDEX learn_courses_open ON learn_courses (opened_at) WHERE status = 'open' AND deleted_at IS NULL;
      CREATE TABLE learn_course_lessons (
        course_id text NOT NULL REFERENCES learn_courses (id),
        lesson_id text NOT NULL REFERENCES video_posts (id),
        position integer NOT NULL,
        PRIMARY KEY (course_id, lesson_id)
      );
      CREATE INDEX learn_course_lessons_lesson ON learn_course_lessons (lesson_id);
      CREATE TABLE learn_enrolments (
        course_id text NOT NULL REFERENCES learn_courses (id),
        user_id text NOT NULL REFERENCES users (id),
        paid boolean NOT NULL DEFAULT false,
        at timestamptz NOT NULL,
        finished_at timestamptz,
        PRIMARY KEY (course_id, user_id)
      );
      CREATE INDEX learn_enrolments_user ON learn_enrolments (user_id);
      CREATE TABLE learn_ratings (
        kind text NOT NULL,
        target_id text NOT NULL,
        user_id text NOT NULL REFERENCES users (id),
        stars integer NOT NULL,
        words text,
        at timestamptz NOT NULL,
        edited_at timestamptz,
        PRIMARY KEY (kind, target_id, user_id)
      );
      CREATE TABLE learn_questions (
        id text PRIMARY KEY,
        lesson_id text NOT NULL REFERENCES video_posts (id),
        step integer NOT NULL DEFAULT 0,
        user_id text NOT NULL REFERENCES users (id),
        words text NOT NULL,
        at timestamptz NOT NULL,
        edited_at timestamptz,
        edits integer NOT NULL DEFAULT 0,
        answer text,
        answered_at timestamptz,
        removed_at timestamptz
      );
      CREATE INDEX learn_questions_lesson ON learn_questions (lesson_id, at) WHERE removed_at IS NULL;
    `,
  },
  {
    // YuhExplore (registers/explore.v1.json): what someone hosts, the times it happens, and who has a place.
    id: 'm4_003_yuhexplore',
    sql: `
      CREATE TABLE explore_experiences (
        id text PRIMARY KEY,
        host_id text NOT NULL REFERENCES users (id),
        title text NOT NULL,
        about text,
        kind text NOT NULL,
        place text,
        language text,
        minutes integer NOT NULL,
        group_size integer NOT NULL,
        ready text[] NOT NULL DEFAULT '{}',
        price_cents integer,
        audience text NOT NULL,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        closed_at timestamptz
      );
      CREATE INDEX explore_experiences_host ON explore_experiences (host_id) WHERE closed_at IS NULL;
      CREATE TABLE explore_sessions (
        id text PRIMARY KEY,
        experience_id text NOT NULL REFERENCES explore_experiences (id),
        starts_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL,
        started_at timestamptz,
        ended_at timestamptz,
        cancelled_at timestamptz
      );
      CREATE INDEX explore_sessions_when ON explore_sessions (starts_at) WHERE cancelled_at IS NULL;
      CREATE INDEX explore_sessions_experience ON explore_sessions (experience_id, starts_at);
      CREATE TABLE explore_people (
        session_id text NOT NULL REFERENCES explore_sessions (id),
        user_id text NOT NULL REFERENCES users (id),
        booked_at timestamptz,
        paid boolean NOT NULL DEFAULT false,
        reminded text[] NOT NULL DEFAULT '{}',
        joined_at timestamptz,
        left_at timestamptz,
        on_stage boolean NOT NULL DEFAULT false,
        invited_at timestamptz,
        hand_at timestamptz,
        removed_at timestamptz,
        PRIMARY KEY (session_id, user_id)
      );
      CREATE INDEX explore_people_user ON explore_people (user_id) WHERE booked_at IS NOT NULL;
    `,
  },
  {
    // What was bought: the order beside a paid YuhCourse or place, and until when giving a place up brings the money back.
    id: 'm4_004_sales',
    sql: `
      ALTER TABLE learn_enrolments ADD COLUMN order_id text;
      ALTER TABLE explore_people ADD COLUMN order_id text;
      ALTER TABLE explore_people ADD COLUMN back_until timestamptz;
      CREATE INDEX explore_people_order ON explore_people (order_id) WHERE order_id IS NOT NULL;
      CREATE INDEX learn_enrolments_order ON learn_enrolments (order_id) WHERE order_id IS NOT NULL;
    `,
  },
  {
    // Whether a YuhCourse is in the public lists on yuhshi.com and in search engines (YuhLessons use the video's own).
    id: 'm4_005_public',
    sql: `ALTER TABLE learn_courses ADD COLUMN searchable boolean NOT NULL DEFAULT false;`,
  },
  {
    // YuhShi Day (registers/yuhshi-day.v1.json): each person's time zone for it, whether they want the reminder, their
    // stamps (seen only by them), and the parts staff paused for safety, every change kept.
    id: 'm4_006_yuhshi_day',
    sql: `
      CREATE TABLE day_people (
        user_id text NOT NULL REFERENCES users (id),
        year integer NOT NULL,
        time_zone text NOT NULL,
        remind boolean NOT NULL DEFAULT false,
        reminded_at timestamptz,
        started_at timestamptz,
        PRIMARY KEY (user_id, year)
      );
      CREATE TABLE day_stamps (
        user_id text NOT NULL REFERENCES users (id),
        year integer NOT NULL,
        with_id text NOT NULL REFERENCES users (id),
        yours text NOT NULL,
        theirs text NOT NULL,
        at timestamptz NOT NULL,
        PRIMARY KEY (user_id, year)
      );
      CREATE TABLE day_pauses (
        id text PRIMARY KEY,
        part text NOT NULL,
        reason text NOT NULL,
        by_id text NOT NULL REFERENCES users (id),
        at timestamptz NOT NULL,
        resumed_by text REFERENCES users (id),
        resumed_at timestamptz
      );
      CREATE UNIQUE INDEX day_pauses_now ON day_pauses (part) WHERE resumed_at IS NULL;
      ALTER TABLE learn_courses ADD COLUMN taster_id text;
    `,
  },
  {
    // Inviting friends (registers/invites.v1.json): invitations, who said they joined from one, and the cover on yours.
    id: 'm4_007_invites',
    sql: `
      CREATE TABLE invites (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users (id),
        code text NOT NULL UNIQUE,
        note text,
        cover text NOT NULL DEFAULT 'plain',
        created_at timestamptz NOT NULL,
        ends_at timestamptz NOT NULL,
        back_at timestamptz
      );
      CREATE INDEX invites_user ON invites (user_id, created_at);
      CREATE TABLE invite_joins (
        user_id text PRIMARY KEY REFERENCES users (id),
        invite_id text NOT NULL REFERENCES invites (id) ON DELETE CASCADE,
        inviter_id text NOT NULL REFERENCES users (id),
        at timestamptz NOT NULL,
        checked_at timestamptz
      );
      CREATE INDEX invite_joins_inviter ON invite_joins (inviter_id, at);
    `,
  },
  {
    // Swap Games (registers/swap-games.v1.json): one person's clue in a YuhShi, its answer and the other person's guess.
    id: 'm4_008_swap_rounds',
    sql: `
      CREATE TABLE swap_rounds (
        exchange_id text NOT NULL REFERENCES exchanges (id),
        user_id text NOT NULL REFERENCES users (id),
        game text NOT NULL,
        answer text,
        choices text[],
        guess text,
        at timestamptz NOT NULL,
        PRIMARY KEY (exchange_id, user_id)
      );
    `,
  },
  {
    // Group YuhShi (registers/group-yuhshi.v1.json): who asked for one, each round, its people with their clues, and the guesses.
    id: 'm4_009_groups',
    sql: `
      CREATE TABLE group_waits (
        user_id text PRIMARY KEY REFERENCES users (id),
        since timestamptz NOT NULL
      );
      CREATE TABLE group_rounds (
        id text PRIMARY KEY,
        game text NOT NULL,
        status text NOT NULL,
        created_at timestamptz NOT NULL,
        due_at timestamptz NOT NULL,
        ended_at timestamptz
      );
      CREATE INDEX group_rounds_due ON group_rounds (status, due_at);
      CREATE TABLE group_people (
        group_id text NOT NULL REFERENCES group_rounds (id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES users (id),
        country text NOT NULL,
        words text,
        photo_id text,
        answer text,
        choices text[],
        clue_at timestamptz,
        left_at timestamptz,
        PRIMARY KEY (group_id, user_id)
      );
      CREATE INDEX group_people_user ON group_people (user_id);
      CREATE TABLE group_guesses (
        group_id text NOT NULL REFERENCES group_rounds (id) ON DELETE CASCADE,
        of_id text NOT NULL REFERENCES users (id),
        by_id text NOT NULL REFERENCES users (id),
        guess text NOT NULL,
        at timestamptz NOT NULL,
        PRIMARY KEY (group_id, of_id, by_id)
      );
    `,
  },
  {
    // Asking the room and watch parties (registers/live-moments.v1.json): what the host asked, the answers, and what plays.
    id: 'm4_010_live_moments',
    sql: `
      CREATE TABLE room_asks (
        id text PRIMARY KEY,
        room text NOT NULL,
        room_id text NOT NULL,
        host_id text NOT NULL REFERENCES users (id),
        kind text NOT NULL,
        words text,
        options text[] NOT NULL DEFAULT '{}',
        opened_at timestamptz NOT NULL,
        outcome jsonb,
        shown_id text,
        closed_at timestamptz
      );
      CREATE UNIQUE INDEX room_asks_open ON room_asks (room, room_id) WHERE closed_at IS NULL;
      CREATE TABLE room_answers (
        id text PRIMARY KEY,
        ask_id text NOT NULL REFERENCES room_asks (id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES users (id),
        choice integer,
        words text,
        meaning text,
        lang text,
        at timestamptz NOT NULL,
        UNIQUE (ask_id, user_id)
      );
      CREATE TABLE watch_parties (
        event_id text PRIMARY KEY REFERENCES yuh_events (id) ON DELETE CASCADE,
        video_id text NOT NULL REFERENCES video_posts (id) ON DELETE CASCADE,
        playing boolean NOT NULL,
        at_seconds double precision NOT NULL,
        since timestamptz NOT NULL
      );
    `,
  },
  {
    // The light games YuhAssist hosts in a live: the round, its answer included, stays here.
    id: 'm4_011_live_games',
    sql: `
      ALTER TABLE room_asks ADD COLUMN game jsonb;
    `,
  },
  {
    // YuhDuet (registers/duets.v1.json). `duets` opens a video to them; `duet_of` is the first video. The database follows
    // the first video itself, so a YuhDuet is hidden whichever part of YuhShi closed, removed or deleted that video.
    id: 'm4_012_duets',
    sql: `
      ALTER TABLE video_posts ADD COLUMN duets boolean NOT NULL DEFAULT false;
      ALTER TABLE video_posts ADD COLUMN duet_of text;
      CREATE TABLE duets (
        video_id text PRIMARY KEY,
        of_id text NOT NULL,
        maker_id text NOT NULL REFERENCES users (id),
        creator_id text NOT NULL REFERENCES users (id),
        wanted text NOT NULL,
        status text NOT NULL,
        created_at timestamptz NOT NULL,
        asked_at timestamptz,
        answered_at timestamptz
      );
      CREATE INDEX video_posts_duet_of ON video_posts (duet_of) WHERE duet_of IS NOT NULL;
      CREATE INDEX duets_of ON duets (of_id);
      CREATE INDEX duets_maker ON duets (maker_id);
      CREATE INDEX duets_creator ON duets (creator_id);
      CREATE FUNCTION duets_follow() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' OR NEW.status IN ('deleted', 'escalated') THEN
          UPDATE video_posts SET visibility = 'only-me' WHERE id IN (SELECT video_id FROM duets WHERE of_id = OLD.id AND status IN ('waiting', 'yes'));
          UPDATE duets SET status = 'gone', answered_at = now() WHERE of_id = OLD.id AND status IN ('waiting', 'yes');
          RETURN NULL;
        END IF;
        UPDATE video_posts v SET visibility = CASE WHEN d.status = 'yes' AND NEW.status = 'posted' AND NEW.visibility = 'everyone' THEN d.wanted ELSE 'only-me' END
          FROM duets d WHERE d.of_id = NEW.id AND v.id = d.video_id AND d.status IN ('waiting', 'yes');
        IF NOT NEW.saveable THEN UPDATE video_posts SET saveable = false WHERE duet_of = NEW.id AND saveable; END IF;
        RETURN NULL;
      END $$;
      CREATE TRIGGER duets_follow AFTER DELETE OR UPDATE OF status, visibility, saveable ON video_posts FOR EACH ROW EXECUTE FUNCTION duets_follow();
      CREATE FUNCTION duets_saveable() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.duet_of IS NOT NULL AND NEW.saveable THEN NEW.saveable := COALESCE((SELECT saveable FROM video_posts WHERE id = NEW.duet_of), false); END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER duets_saveable BEFORE UPDATE OF saveable, duet_of ON video_posts FOR EACH ROW EXECUTE FUNCTION duets_saveable();
      CREATE FUNCTION duets_blocked() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE video_posts SET visibility = 'only-me' WHERE id IN (SELECT video_id FROM duets WHERE status IN ('waiting', 'yes') AND ((maker_id = NEW.blocker_id AND creator_id = NEW.blocked_id) OR (maker_id = NEW.blocked_id AND creator_id = NEW.blocker_id)));
        UPDATE duets SET status = 'gone', answered_at = now() WHERE status IN ('waiting', 'yes') AND ((maker_id = NEW.blocker_id AND creator_id = NEW.blocked_id) OR (maker_id = NEW.blocked_id AND creator_id = NEW.blocker_id));
        RETURN NULL;
      END $$;
      CREATE TRIGGER duets_blocked AFTER INSERT ON blocks FOR EACH ROW EXECUTE FUNCTION duets_blocked();
    `,
  },
  {
    // Wings (registers/turn-wings.v1.json): user_id answered the other person's turn `step`, once.
    id: 'm4_013_turn_wings',
    sql: `
      CREATE TABLE turn_wings (
        exchange_id text NOT NULL REFERENCES exchanges (id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES users (id),
        step text NOT NULL,
        kind text NOT NULL,
        lang text NOT NULL,
        form int NOT NULL,
        at timestamptz NOT NULL,
        PRIMARY KEY (exchange_id, user_id, step)
      );
    `,
  },
  {
    // Culture lenses (registers/lenses.v1.json). A change starts a new round, so earlier answers no longer count.
    id: 'm4_014_culture_lenses',
    sql: `
      CREATE TABLE culture_lenses (
        id text PRIMARY KEY,
        name text NOT NULL,
        places text[] NOT NULL,
        origin text NOT NULL,
        meaning text NOT NULL,
        artist text NOT NULL,
        way text NOT NULL,
        aspect real NOT NULL,
        round int NOT NULL DEFAULT 1,
        status text NOT NULL,
        made_by text NOT NULL,
        changed_at timestamptz NOT NULL,
        down_by text,
        down_why text
      );
      CREATE TABLE culture_lens_answers (
        lens_id text NOT NULL REFERENCES culture_lenses (id) ON DELETE CASCADE,
        round int NOT NULL,
        advisor_id text NOT NULL,
        yes boolean NOT NULL,
        knows text NOT NULL,
        note text,
        at timestamptz NOT NULL,
        PRIMARY KEY (lens_id, round, advisor_id)
      );
      CREATE TABLE culture_lens_notes (
        id text PRIMARY KEY,
        lens_id text NOT NULL REFERENCES culture_lenses (id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES users (id),
        words text NOT NULL,
        at timestamptz NOT NULL,
        done_at timestamptz,
        done_by text
      );
    `,
  },
  {
    // Wings in a Group YuhShi (registers/turn-wings.v1.json `group`): one per person on each of the others' clues.
    id: 'm4_015_group_wings',
    sql: `
      CREATE TABLE group_wings (
        group_id text NOT NULL REFERENCES group_rounds (id) ON DELETE CASCADE,
        of_id text NOT NULL REFERENCES users (id),
        by_id text NOT NULL REFERENCES users (id),
        kind text NOT NULL,
        lang text NOT NULL,
        form int NOT NULL,
        at timestamptz NOT NULL,
        PRIMARY KEY (group_id, of_id, by_id)
      );
    `,
  },
  {
    // A teacher's own link to a paid YuhCourse (registers/learn.v1.json course.paid.ownLink), and who opened it last when.
    id: 'm4_016_learn_own_link',
    sql: `
      CREATE TABLE learn_course_links (
        course_id text PRIMARY KEY REFERENCES learn_courses (id) ON DELETE CASCADE,
        code text NOT NULL
      );
      CREATE TABLE learn_link_opens (
        course_id text NOT NULL REFERENCES learn_courses (id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES users (id),
        at timestamptz NOT NULL,
        PRIMARY KEY (course_id, user_id)
      );
    `,
  },
  {
    // Live classes in a YuhCourse (registers/learn.v1.json classes): the times, and who came in or was reminded.
    id: 'm4_017_live_classes',
    sql: `
      CREATE TABLE learn_classes (
        id text PRIMARY KEY,
        course_id text NOT NULL REFERENCES learn_courses (id) ON DELETE CASCADE,
        title text NOT NULL,
        about text,
        minutes integer NOT NULL,
        starts_at timestamptz NOT NULL,
        started_at timestamptz,
        ended_at timestamptz,
        cancelled_at timestamptz,
        created_at timestamptz NOT NULL
      );
      CREATE INDEX learn_classes_when ON learn_classes (starts_at) WHERE cancelled_at IS NULL;
      CREATE INDEX learn_classes_course ON learn_classes (course_id, starts_at);
      CREATE TABLE learn_class_people (
        class_id text NOT NULL REFERENCES learn_classes (id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES users (id),
        reminded text[] NOT NULL DEFAULT '{}',
        joined_at timestamptz,
        left_at timestamptz,
        on_stage boolean NOT NULL DEFAULT false,
        invited_at timestamptz,
        hand_at timestamptz,
        removed_at timestamptz,
        PRIMARY KEY (class_id, user_id)
      );
      CREATE INDEX learn_class_people_user ON learn_class_people (user_id);
    `,
  },
  {
    // Replies to YuhKin posts, one level deep, and what YuhShi announces in a group (registers/kin.v1.json).
    id: 'm4_018_kin_replies',
    sql: `
      CREATE TABLE kin_replies (
        id text PRIMARY KEY,
        post_id text NOT NULL REFERENCES kin_posts (id) ON DELETE CASCADE,
        author_id text NOT NULL REFERENCES users (id),
        -- The reply it answers, when it answers one rather than the post.
        to_id text REFERENCES kin_replies (id) ON DELETE SET NULL,
        body text NOT NULL,
        created_at timestamptz NOT NULL,
        hidden_at timestamptz,
        hidden_by text REFERENCES users (id)
      );
      CREATE INDEX kin_replies_post ON kin_replies (post_id, created_at);
      CREATE INDEX kin_replies_author ON kin_replies (author_id);
      CREATE INDEX kin_replies_at ON kin_replies (created_at);
      CREATE TABLE kin_announcements (
        id text PRIMARY KEY,
        group_id text NOT NULL REFERENCES kin_groups (id),
        body text NOT NULL,
        days integer NOT NULL,
        made_by text NOT NULL REFERENCES users (id),
        made_at timestamptz NOT NULL,
        decided_by text REFERENCES users (id),
        decided_at timestamptz,
        approved boolean,
        -- Shown from its approval until then; ended early by moving it forward.
        until_at timestamptz,
        CHECK (decided_by IS NULL OR decided_by <> made_by)
      );
      CREATE INDEX kin_announcements_open ON kin_announcements (group_id, until_at);
    `,
  },
];
