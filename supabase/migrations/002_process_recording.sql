-- Step 11: claim and finish a recording atomically.
-- Run once in the Supabase SQL editor (safe to run again: everything is "create or replace").
-- Only the server (secret key = service_role) may call these; students cannot.

-- Claim a recording for processing with ONE update. Returns the claimed row, or no row if it
-- is already running (claimed less than 3 minutes ago) or already finished.
-- Claimable: status created or failed, or processing that started more than 3 minutes ago
-- (the server stopped halfway). The student row is locked first, so two calls for the same
-- student run one after the other, and a student never has two recordings processing at once.
create or replace function public.claim_recording(p_id uuid, p_student uuid)
returns setof public.recordings
language plpgsql
security definer
set search_path = public
as $$
begin
  perform 1 from students where id = p_student for update;

  return query
  update recordings r
     set status = 'processing',
         processing_started_at = now(),
         error = null
   where r.id = p_id
     and r.student_id = p_student
     and (
       r.status in ('created', 'failed')
       or (r.status = 'processing' and r.processing_started_at < now() - interval '3 minutes')
     )
     and not exists (
       select 1 from recordings o
        where o.student_id = p_student
          and o.id <> p_id
          and o.status = 'processing'
          and o.processing_started_at >= now() - interval '3 minutes'
     )
  returning r.*;
end;
$$;

-- Save the result AND move the student's progress in one transaction.
-- p_claimed_at is the processing_started_at the claim returned: if another call has since
-- re-claimed the recording, nothing is written. p_expected_* is the progress the engine
-- started from: if it changed meanwhile, nothing is written either.
-- Returns 'done', 'not_claimed' or 'state_changed'.
create or replace function public.finish_recording(
  p_id uuid,
  p_student uuid,
  p_claimed_at timestamptz,
  p_seconds numeric,
  p_transcript jsonb,
  p_checks jsonb,
  p_feedback jsonb,
  p_expected_fix text,
  p_expected_landed int,
  p_next_fix text,
  p_next_landed int
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  s students%rowtype;
begin
  select * into s from students where id = p_student for update;
  if not found then
    return 'not_claimed';
  end if;

  perform 1 from recordings
   where id = p_id and student_id = p_student
     and status = 'processing' and processing_started_at = p_claimed_at
   for update;
  if not found then
    return 'not_claimed';
  end if;

  if s.current_fix is distinct from p_expected_fix or s.times_landed <> p_expected_landed then
    return 'state_changed';
  end if;

  update recordings
     set status = 'done',
         seconds = p_seconds,
         transcript = p_transcript,
         checks = p_checks,
         feedback = p_feedback,
         fix = p_next_fix,
         error = null
   where id = p_id;

  update students
     set current_fix = p_next_fix,
         times_landed = p_next_landed
   where id = p_student;

  return 'done';
end;
$$;

revoke all on function public.claim_recording(uuid, uuid) from public, anon, authenticated;
revoke all on function public.finish_recording(uuid, uuid, timestamptz, numeric, jsonb, jsonb, jsonb, text, int, text, int)
  from public, anon, authenticated;
grant execute on function public.claim_recording(uuid, uuid) to service_role;
grant execute on function public.finish_recording(uuid, uuid, timestamptz, numeric, jsonb, jsonb, jsonb, text, int, text, int)
  to service_role;
