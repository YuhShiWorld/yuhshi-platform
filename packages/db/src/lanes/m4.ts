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
];
