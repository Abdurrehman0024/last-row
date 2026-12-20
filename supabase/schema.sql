create table students (
  id uuid primary key references auth.users on delete cascade,
  job text not null default '',
  practice_days int[] not null default '{1,3,5}',
  time_zone text not null default 'Asia/Karachi',
  reminders_on boolean not null default true,
  consented_at timestamptz,
  current_fix text check (current_fix in ('structure','pauses','variety')),
  times_landed int not null default 0,
  last_reminded_on date,
  comeback_sent_at timestamptz,
  created_at timestamptz not null default now()
);

create table recordings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references students on delete cascade,
  topic text not null,
  audio_path text,
  status text not null default 'created'
    check (status in ('created','processing','done','needs_retake','failed')),
  processing_started_at timestamptz,
  seconds numeric,
  transcript jsonb,
  checks jsonb,
  feedback jsonb,
  fix text,
  error text,
  created_at timestamptz not null default now()
);
create index on recordings (student_id, created_at desc);

create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references students on delete cascade,
  question text not null,
  answer text not null,
  helpful boolean,
  created_at timestamptz not null default now()
);
create index on chat_messages (student_id, created_at desc);

alter table students enable row level security;
alter table recordings enable row level security;
alter table chat_messages enable row level security;

create policy "own row" on students for select to authenticated
  using (id = (select auth.uid()));
create policy "edit own row" on students for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "own recordings" on recordings for select to authenticated
  using (student_id = (select auth.uid()));
create policy "own chat" on chat_messages for select to authenticated
  using (student_id = (select auth.uid()));

-- Explicit grants, so this works even on projects that don't expose new tables automatically.
-- Row-level security above still limits each student to their own rows; anon gets nothing.
grant usage on schema public to authenticated, service_role;
grant select on students, recordings, chat_messages to authenticated;
grant all on students, recordings, chat_messages to service_role;
revoke all on students, recordings, chat_messages from anon;

-- Students may change their settings, never their progress.
revoke insert, update, delete on students, recordings, chat_messages from anon, authenticated;
grant update (job, practice_days, time_zone, reminders_on, consented_at) on students to authenticated;
