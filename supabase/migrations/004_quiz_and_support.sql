-- Quiz memory, and distress replies that never use up a question.
-- Run once in the Supabase SQL editor BEFORE deploying the code that needs it (safe to run again).

-- One row per student: the quiz they are in. A separate table, not columns on students, because
-- students may read their own students row and expected_points holds the answers.
create table if not exists public.quiz_sessions (
  student_id uuid primary key references public.students on delete cascade,
  quiz_active boolean not null default false,
  current_question text not null default '',
  expected_points text[] not null default '{}',  -- 2 to 3 key points from the lecture card
  card_id int,                                   -- the card the current question comes from
  asked_cards int[] not null default '{}',       -- cards already used, so a quiz never repeats one
  questions_asked int not null default 0,
  correct_count int not null default 0,
  updated_at timestamptz not null default now()
);

-- Only the server (secret key = service_role) reads or writes. Row Level Security with no
-- policies means students and anonymous visitors can't see a single row.
alter table public.quiz_sessions enable row level security;
revoke all on public.quiz_sessions from public, anon, authenticated;
grant all on public.quiz_sessions to service_role;

-- False for replies to a student in distress: they never count toward the daily question limit.
alter table public.chat_messages add column if not exists counted boolean not null default true;

-- Make the API see the new table and column straight away.
notify pgrst, 'reload schema';
