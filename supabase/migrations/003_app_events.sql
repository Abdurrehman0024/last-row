-- The app's event log in plain words (lib/log.ts): every failure and every fallback a student was
-- given, so the owner can read what failed, why, and what the student saw.
-- Run once in the Supabase SQL editor (safe to run again).
--
-- No speech, questions, answers, feedback text, emails or keys are ever written here: only ids,
-- plain sentences built from content-free facts, and short codes.
-- student_id and recording_id have no foreign key on purpose: an event must still save when the
-- row is missing (that can be the very failure being logged), and it outlives a deleted recording.

create table if not exists public.app_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  level text not null check (level in ('error', 'warn', 'info')),
  area text not null,          -- recording, upload, chat, page, guardrails, feedback, phone
  message text not null,       -- the story: what failed, why, what the student saw
  kind text,                   -- busy, down, timeout, setup, bug
  service text,                -- speech, ai, moderation, database, storage, app
  student_id uuid,
  recording_id uuid,
  details jsonb not null default '{}'::jsonb
);

create index if not exists app_events_created_at on public.app_events (created_at desc);
create index if not exists app_events_student on public.app_events (student_id, created_at desc);

-- Only the server (secret key = service_role) reads or writes. Row Level Security with no
-- policies means students and anonymous visitors can't see a single row.
alter table public.app_events enable row level security;
revoke all on public.app_events from public, anon, authenticated;
grant all on public.app_events to service_role;
