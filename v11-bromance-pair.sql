-- DOPAMIN AWARDS V11 · 브로맨스상 2명 선택 패치
-- 기존 질문/회원/투표 데이터는 삭제하지 않습니다.

alter table public.awards_questions
  add column if not exists answer_mode text not null default 'single';

do $awards_answer_mode$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'awards_questions_answer_mode_check'
      and conrelid = 'public.awards_questions'::regclass
  ) then
    alter table public.awards_questions
      add constraint awards_questions_answer_mode_check
      check (answer_mode in ('single','pair'));
  end if;
end;
$awards_answer_mode$;

-- 브로맨스상만 두 명 선택 질문으로 사용
update public.awards_questions
set answer_mode = 'pair',
    updated_at = now()
where is_active = true
  and award_name ilike '%브로맨스%';

-- 5) 공개 투표 제출 RPC --------------------------------------------------------
create or replace function public.submit_awards_vote(
  p_voter_name text,
  p_answers jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_submission_id uuid := gen_random_uuid();
  v_voter text := trim(coalesce(p_voter_name, ''));
  v_voter_normalized text := lower(regexp_replace(v_voter, '[[:space:]]+', '', 'g'));
  v_active_count int;
  v_answer_count int;
  v_allow_repeat boolean;
  v_voting_open boolean;
begin
  select voting_open, allow_repeat_nominee
    into v_voting_open, v_allow_repeat
  from public.awards_settings
  where id = 1;

  if coalesce(v_voting_open, false) = false then
    raise exception 'VOTING_CLOSED';
  end if;

  if char_length(v_voter) < 1 or char_length(v_voter) > 30 then
    raise exception 'INVALID_VOTER_NAME';
  end if;

  if not exists (
    select 1
    from public.awards_members m
    where m.is_active = true
      and lower(regexp_replace(trim(m.name), '[[:space:]]+', '', 'g')) = v_voter_normalized
  ) then
    raise exception 'UNKNOWN_MEMBER';
  end if;

  if p_answers is null or jsonb_typeof(p_answers) <> 'array' then
    raise exception 'INVALID_ANSWERS';
  end if;

  select count(*) into v_active_count
  from public.awards_questions
  where is_active = true;

  select count(*) into v_answer_count
  from jsonb_array_elements(p_answers);

  if v_active_count = 0 or v_answer_count <> v_active_count then
    raise exception 'ANSWER_COUNT_MISMATCH';
  end if;

  if exists (
    select 1
    from (
      select (x->>'question_id')::uuid as question_id, count(*) as cnt
      from jsonb_array_elements(p_answers) x
      group by (x->>'question_id')::uuid
    ) s
    left join public.awards_questions q
      on q.id = s.question_id and q.is_active = true
    where s.cnt <> 1 or q.id is null
  ) then
    raise exception 'INVALID_QUESTION';
  end if;

  -- 일반 질문: 한 명
  if exists (
    select 1
    from jsonb_array_elements(p_answers) x
    join public.awards_questions q
      on q.id = (x->>'question_id')::uuid
     and q.is_active = true
    where q.answer_mode = 'single'
      and (
        char_length(trim(coalesce(x->>'answer_name',''))) < 1
        or char_length(trim(coalesce(x->>'answer_name',''))) > 30
      )
  ) then
    raise exception 'INVALID_ANSWER_NAME';
  end if;

  -- 2명 선택 질문: 정확히 두 명이 필요
  if exists (
    select 1
    from jsonb_array_elements(p_answers) x
    join public.awards_questions q
      on q.id = (x->>'question_id')::uuid
     and q.is_active = true
    where q.answer_mode = 'pair'
      and (
        jsonb_typeof(x->'answer_names') is distinct from 'array'
        or case
             when jsonb_typeof(x->'answer_names') = 'array'
             then jsonb_array_length(x->'answer_names') <> 2
             else false
           end
      )
  ) then
    raise exception 'PAIR_REQUIRES_TWO_MEMBERS';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_answers) x
    join public.awards_questions q
      on q.id = (x->>'question_id')::uuid
     and q.is_active = true
    cross join lateral jsonb_array_elements_text(x->'answer_names') as n(name)
    where q.answer_mode = 'pair'
      and (
        char_length(trim(coalesce(n.name,''))) < 1
        or char_length(trim(coalesce(n.name,''))) > 30
      )
  ) then
    raise exception 'INVALID_ANSWER_NAME';
  end if;

  -- 일반 질문의 후보는 활동중 회원이어야 함
  if exists (
    select 1
    from jsonb_array_elements(p_answers) x
    join public.awards_questions q
      on q.id = (x->>'question_id')::uuid
     and q.is_active = true
    where q.answer_mode = 'single'
      and not exists (
        select 1
        from public.awards_members m
        where m.is_active = true
          and lower(regexp_replace(trim(m.name), '[[:space:]]+', '', 'g')) =
              lower(regexp_replace(trim(coalesce(x->>'answer_name', '')), '[[:space:]]+', '', 'g'))
      )
  ) then
    raise exception 'UNKNOWN_MEMBER';
  end if;

  -- 2명 선택 질문의 두 후보도 각각 활동중 회원이어야 함
  if exists (
    select 1
    from jsonb_array_elements(p_answers) x
    join public.awards_questions q
      on q.id = (x->>'question_id')::uuid
     and q.is_active = true
    cross join lateral jsonb_array_elements_text(x->'answer_names') as n(name)
    where q.answer_mode = 'pair'
      and not exists (
        select 1
        from public.awards_members m
        where m.is_active = true
          and lower(regexp_replace(trim(m.name), '[[:space:]]+', '', 'g')) =
              lower(regexp_replace(trim(n.name), '[[:space:]]+', '', 'g'))
      )
  ) then
    raise exception 'UNKNOWN_MEMBER';
  end if;

  -- 브로맨스 조합에서 같은 사람을 두 번 선택할 수 없음
  if exists (
    select 1
    from jsonb_array_elements(p_answers) x
    join public.awards_questions q
      on q.id = (x->>'question_id')::uuid
     and q.is_active = true
    where q.answer_mode = 'pair'
      and (
        select count(distinct lower(regexp_replace(trim(n.name), '[[:space:]]+', '', 'g')))
        from jsonb_array_elements_text(x->'answer_names') as n(name)
      ) <> 2
  ) then
    raise exception 'PAIR_SAME_MEMBER';
  end if;

  if coalesce(v_allow_repeat, true) = false and exists (
    with nominees as (
      select lower(regexp_replace(trim(x->>'answer_name'), '[[:space:]]+', '', 'g')) as normalized_name
      from jsonb_array_elements(p_answers) x
      join public.awards_questions q
        on q.id = (x->>'question_id')::uuid
       and q.is_active = true
      where q.answer_mode = 'single'

      union all

      select lower(regexp_replace(trim(n.name), '[[:space:]]+', '', 'g')) as normalized_name
      from jsonb_array_elements(p_answers) x
      join public.awards_questions q
        on q.id = (x->>'question_id')::uuid
       and q.is_active = true
      cross join lateral jsonb_array_elements_text(x->'answer_names') as n(name)
      where q.answer_mode = 'pair'
    )
    select 1
    from nominees
    group by normalized_name
    having count(*) > 1
  ) then
    raise exception 'REPEAT_NOMINEE_NOT_ALLOWED';
  end if;

  insert into public.awards_submissions(id, voter_name)
  values (v_submission_id, v_voter);

  insert into public.awards_answers(submission_id, question_id, answer_name)
  select
    v_submission_id,
    q.id,
    case
      when q.answer_mode = 'pair' then (
        select string_agg(
          trim(n.name),
          ' × '
          order by lower(regexp_replace(trim(n.name), '[[:space:]]+', '', 'g'))
        )
        from jsonb_array_elements_text(x->'answer_names') as n(name)
      )
      else trim(x->>'answer_name')
    end
  from jsonb_array_elements(p_answers) x
  join public.awards_questions q
    on q.id = (x->>'question_id')::uuid
   and q.is_active = true;

  return v_submission_id;
exception
  when unique_violation then
    raise exception 'DUPLICATE_VOTER';
end;
$$;

revoke all on function public.submit_awards_vote(text, jsonb) from public;
grant execute on function public.submit_awards_vote(text, jsonb) to anon, authenticated;
