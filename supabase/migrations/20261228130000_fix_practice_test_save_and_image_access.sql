-- Forward-only repair for Word-imported practice-test questions.
-- This migration does not drop tables, rows, functions, policies, or sequences.
-- It fixes the old admin_save_test insert after image_path was added, saves
-- image_path with each question in the same RPC, and grants members access to
-- images/answer keys only when they are entitled to see them.

begin;

-- 1. Ensure the optional question image column exists.
alter table public.practice_questions
  add column if not exists image_path text;

-- 2. Replace the existing staff save implementation without changing its
-- signature or the public.admin_save_test wrapper.
-- IMPORTANT: list columns explicitly. The old `INSERT ... VALUES (...)`
-- assumed practice_questions had exactly four columns. It now has image_path.
create or replace function beta_admin.save_test(
  test_number integer,
  test_title text,
  questions jsonb,
  release boolean
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  qid integer;
  live boolean;
  answer integer;
  image_path_value text;
begin
  perform beta_admin.require_staff();

  if nullif(trim(test_title), '') is null
     or length(test_title) > 200
     or release is null then
    raise exception 'Enter a title and 1–100 questions';
  end if;

  if jsonb_typeof(questions) is distinct from 'array' then
    raise exception 'Enter a title and 1–100 questions';
  end if;

  if jsonb_array_length(questions) not between 1 and 100 then
    raise exception 'Enter a title and 1–100 questions';
  end if;

  if test_number is null then
    test_number := nextval('beta_admin.test_ids');
    insert into public.practice_tests (id, title, published)
    values (test_number, trim(test_title), false);
  else
    select t.published
      into strict live
      from public.practice_tests as t
     where t.id = test_number
     for update;

    if live or exists (
      select 1
        from public.test_attempts as a
       where a.test_id = test_number
    ) then
      raise exception 'Released tests are locked';
    end if;

    delete from public.practice_keys as k
     using public.practice_questions as q
     where k.question_id = q.id
       and q.test_id = test_number;

    delete from public.practice_questions
     where test_id = test_number;
  end if;

  for item in
    select value
      from jsonb_array_elements(questions)
  loop
    if jsonb_typeof(item) is distinct from 'object' then
      raise exception 'Each question must be an object';
    end if;

    if jsonb_typeof(item->'prompt') is distinct from 'string'
       or nullif(trim(item->>'prompt'), '') is null then
      raise exception 'Each question needs non-empty question text';
    end if;

    if jsonb_typeof(item->'options') is distinct from 'array' then
      raise exception 'Each question needs exactly four choices';
    end if;

    if jsonb_array_length(item->'options') <> 4 then
      raise exception 'Each question needs exactly four choices';
    end if;

    if exists (
      select 1
        from jsonb_array_elements(item->'options') as option_value
       where jsonb_typeof(option_value) is distinct from 'string'
          or nullif(trim(option_value #>> '{}'), '') is null
    ) then
      raise exception 'Each question needs four non-empty choices';
    end if;

    if jsonb_typeof(item->'correct') is distinct from 'number'
       or (item->>'correct') !~ '^[0-3]$' then
      raise exception 'Each question needs one correct answer from 0 to 3';
    end if;

    answer := (item->>'correct')::integer;
    image_path_value := nullif(btrim(item->>'image_path'), '');
    qid := nextval('beta_admin.question_ids');

    insert into public.practice_questions
      (id, test_id, prompt, options, image_path)
    values
      (qid, test_number, trim(item->>'prompt'), item->'options', image_path_value);

    insert into public.practice_keys (question_id, correct)
    values (qid, answer);
  end loop;

  update public.practice_tests
     set title = trim(test_title),
         published = release
   where id = test_number;

  return test_number;
end;
$$;

-- Preserve the function's existing access model explicitly.
revoke all on function beta_admin.save_test(integer, text, jsonb, boolean)
  from public, anon;
grant execute on function beta_admin.save_test(integer, text, jsonb, boolean)
  to authenticated;

-- 3. Keep the image-association RPC available for compatibility with older
-- deployed clients. The updated Admin.jsx saves image_path via admin_save_test
-- and no longer depends on this second RPC.
create or replace function public.admin_set_question_image(
  test_number text,
  question_index integer,
  image_storage_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_question_id integer;
begin
  perform beta_admin.require_staff();

  if question_index is null or question_index < 0 then
    raise exception 'Question index must be zero or greater.';
  end if;

  select question.id
    into target_question_id
    from public.practice_questions as question
   where question.test_id::text = test_number
   order by question.id
   offset question_index
   limit 1;

  if target_question_id is null then
    raise exception 'Question % was not found for test %.',
      question_index + 1, test_number;
  end if;

  update public.practice_questions
     set image_path = nullif(btrim(image_storage_path), '')
   where id = target_question_id;
end;
$$;

revoke all on function public.admin_set_question_image(text, integer, text)
  from public, anon;
grant execute on function public.admin_set_question_image(text, integer, text)
  to authenticated;

-- 4. Members with Placement access may create signed URLs only for images
-- attached to published practice tests. Staff image-upload/read policies from
-- the existing admin migration remain unchanged.
do $$
begin
  if not exists (
    select 1
      from pg_policies
     where schemaname = 'storage'
       and tablename = 'objects'
       and policyname = 'member_read_published_practice_test_images'
  ) then
    create policy member_read_published_practice_test_images
      on storage.objects
      for select
      to authenticated
      using (
        bucket_id = 'course-media'
        and exists (
          select 1
            from public.practice_questions as q
            join public.practice_tests as t on t.id = q.test_id
           where q.image_path = storage.objects.name
             and t.published = true
             and exists (
               select 1
                 from public.purchases as p
                where p.user_id = (select auth.uid())
                  and p.product = 'placement'
             )
        )
      );
  end if;
end;
$$;

-- 5. Do not expose practice_keys through direct table SELECT. This RPC returns
-- keys only to a Placement owner after that user has completed this published
-- test, allowing the existing answer-review UI to work without opening keys
-- to students before submission.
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

notify pgrst, 'reload schema';

commit;
