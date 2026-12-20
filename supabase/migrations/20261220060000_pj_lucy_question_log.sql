-- Lucy's unanswered-question log (added 2026-12-20).
-- Holds only the text of questions that Lucy's operator could not match to a recorded answer,
-- so Pepper can see what visitors ask and decide on new recordings. Nothing about who asked.
-- Written only by the pj-lucy Edge Function with the server key. No public access.
create table if not exists public.pj_lucy_question_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  question text not null check (char_length(question) between 1 and 300),
  closest_clip text,
  score real
);

alter table public.pj_lucy_question_log enable row level security;
-- No policies on purpose: browsers can neither read nor write this table.
revoke all on public.pj_lucy_question_log from anon, authenticated;
