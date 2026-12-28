-- Repair migration for installations where the initial Word-image migration
-- was already applied but PostgREST cannot find the RPC in its schema cache.
-- Safe to run more than once.

alter table public.practice_questions
  add column if not exists image_path text;

create or replace function public.admin_set_question_image(
  test_number text,
  question_index integer,
  image_storage_path text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target_question_id text;
begin
  if auth.uid() is null or coalesce(public.is_site_admin(), false) is not true then
    raise exception 'Only site administrators can update practice question images.';
  end if;

  if question_index is null or question_index < 0 then
    raise exception 'Question index must be zero or greater.';
  end if;

  select question.id::text
    into target_question_id
  from public.practice_questions as question
  where question.test_id::text = test_number
  order by question.id
  offset question_index
  limit 1;

  if target_question_id is null then
    raise exception 'Question % was not found for test %.', question_index + 1, test_number;
  end if;

  update public.practice_questions
  set image_path = nullif(btrim(image_storage_path), '')
  where id::text = target_question_id;
end;
$$;

grant execute on function public.admin_set_question_image(text, integer, text)
  to authenticated;

notify pgrst, 'reload schema';
