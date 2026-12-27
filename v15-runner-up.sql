-- V15: administrator-only runner-up selection for the atmosphere award.
begin;
alter table public.awards_winner_overrides add column excluded_name text check (excluded_name is null or char_length(btrim(excluded_name)) between 1 and 100);
alter policy "awards admins insert valid overrides" on public.awards_winner_overrides with check (
 (select public.is_awards_admin())
 and exists (select 1 from public.awards_settings s where s.id=1 and not s.voting_open)
 and exists (
   with counts as (
     select lower(regexp_replace(btrim(a.answer_name),'[[:space:]]+','','g')) nominee,count(*) votes
     from public.awards_answers a where a.question_id=awards_winner_overrides.question_id group by 1
   )
   select 1 from counts c
   where c.nominee=lower(regexp_replace(btrim(awards_winner_overrides.winner_name),'[[:space:]]+','','g'))
   and (
     (awards_winner_overrides.excluded_name is null and c.votes=(select max(votes) from counts) and (select count(*) from counts t where t.votes=c.votes)>1)
     or
     (awards_winner_overrides.excluded_name is not null
       and exists(select 1 from public.awards_questions q where q.id=awards_winner_overrides.question_id and q.award_name like '분위기 하드캐리상%')
       and exists(select 1 from counts e where e.nominee=lower(regexp_replace(btrim(awards_winner_overrides.excluded_name),'[[:space:]]+','','g')) and e.votes=(select max(votes) from counts))
       and c.nominee<>lower(regexp_replace(btrim(awards_winner_overrides.excluded_name),'[[:space:]]+','','g'))
       and c.votes=(select max(votes) from counts x where x.nominee<>lower(regexp_replace(btrim(awards_winner_overrides.excluded_name),'[[:space:]]+','','g'))))
   )
 )
);
alter policy "awards admins update valid overrides" on public.awards_winner_overrides using ((select public.is_awards_admin())) with check (
 (select public.is_awards_admin())
 and exists (select 1 from public.awards_settings s where s.id=1 and not s.voting_open)
 and exists (
   with counts as (
     select lower(regexp_replace(btrim(a.answer_name),'[[:space:]]+','','g')) nominee,count(*) votes
     from public.awards_answers a where a.question_id=awards_winner_overrides.question_id group by 1
   )
   select 1 from counts c
   where c.nominee=lower(regexp_replace(btrim(awards_winner_overrides.winner_name),'[[:space:]]+','','g'))
   and (
     (awards_winner_overrides.excluded_name is null and c.votes=(select max(votes) from counts) and (select count(*) from counts t where t.votes=c.votes)>1)
     or
     (awards_winner_overrides.excluded_name is not null
       and exists(select 1 from public.awards_questions q where q.id=awards_winner_overrides.question_id and q.award_name like '분위기 하드캐리상%')
       and exists(select 1 from counts e where e.nominee=lower(regexp_replace(btrim(awards_winner_overrides.excluded_name),'[[:space:]]+','','g')) and e.votes=(select max(votes) from counts))
       and c.nominee<>lower(regexp_replace(btrim(awards_winner_overrides.excluded_name),'[[:space:]]+','','g'))
       and c.votes=(select max(votes) from counts x where x.nominee<>lower(regexp_replace(btrim(awards_winner_overrides.excluded_name),'[[:space:]]+','','g'))))
   )
 )
);
commit;
