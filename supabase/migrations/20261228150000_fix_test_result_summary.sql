-- Forward-only repair for the practice-test result breakdown.
-- This migration does not drop or delete existing tables, functions, tests,
-- attempts, questions, answer keys, or storage objects.
--
-- The client previously called completed_test_answer_key and silently
-- swallowed lookup errors, so the scorecard showed a score but displayed
-- dashes for correct/incorrect answers. This migration adds one RPC that
-- submits the attempt and returns the authoritative counts in one operation.

begin;

-- Recreate the post-submission answer-key RPC used for answer review.
-- Correct answers remain unavailable until the current member has completed
-- the specified published test and owns Placement.
create or replace function public.completed_test_answer_key(test_number integer)
returns table(question_id integer, correct integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to view this answer key.';
  end if;

  if not exists (
    select 1
      from public.purchases as p
     where p.user_id = auth.uid()
       and p.product = 'placement'
  ) then
    raise exception 'Placement access is required.';
  end if;

  if not exists (
    select 1
      from public.practice_tests as t
      join public.test_attempts as a on a.test_id = t.id
     where t.id = test_number
       and t.published = true
       and a.user_id = auth.uid()
       and a.score is not null
  ) then
    raise exception 'The answer key is available only after completing this test.';
  end if;

  return query
    select q.id, k.correct
      from public.practice_questions as q
      join public.practice_keys as k on k.question_id = q.id
     where q.test_id = test_number
     order by q.id;
end;
$$;

revoke all on function public.completed_test_answer_key(integer)
  from public, anon;
grant execute on function public.completed_test_answer_key(integer)
  to authenticated;

-- Submit the test via the existing save_test RPC, then read the persisted
-- answer object and compare it against the database answer key. Returning a
-- JSON object makes score, correct count, and total count available together.
create or replace function public.submit_test_with_summary(
  test_number integer,
  responses jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved_score integer;
  saved_answers jsonb;
  question_count integer;
  keyed_question_count integer;
  correct_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in before submitting this test.';
  end if;

  -- Keep all existing eligibility, validation, scoring, and one-submission
  -- rules in the established save_test function.
  saved_score := public.save_test(test_number, responses, true);

  select a.answers
    into saved_answers
    from public.test_attempts as a
   where a.user_id = auth.uid()
     and a.test_id = test_number;

  if not found or saved_answers is null then
    raise exception 'The submitted attempt could not be found.';
  end if;

  select
    count(*)::integer,
    count(k.question_id)::integer,
    (count(*) filter (
      where saved_answers ->> q.id::text = k.correct::text
    ))::integer
    into question_count, keyed_question_count, correct_count
    from public.practice_questions as q
    left join public.practice_keys as k on k.question_id = q.id
   where q.test_id = test_number;

  if question_count = 0 then
    raise exception 'This test has no questions.';
  end if;

  if keyed_question_count <> question_count then
    raise exception 'The answer key is incomplete for this test. Contact the site administrator.';
  end if;

  return jsonb_build_object(
    'score', saved_score,
    'correct', correct_count,
    'incorrect', question_count - correct_count,
    'total', question_count
  );
end;
$$;

revoke all on function public.submit_test_with_summary(integer, jsonb)
  from public, anon;
grant execute on function public.submit_test_with_summary(integer, jsonb)
  to authenticated;

notify pgrst, 'reload schema';

commit;
