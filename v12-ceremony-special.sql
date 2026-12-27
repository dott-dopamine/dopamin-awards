-- V12: apply ONLY to the awards database in jei-dashboard.
-- Additive; does not write to questions, answers, submissions or members.
begin;
create table public.awards_special_awards (
 id uuid primary key default gen_random_uuid(),
 award_name text not null check (char_length(btrim(award_name)) between 1 and 40),
 title text not null check (char_length(btrim(title)) between 1 and 100),
 winners text[] not null check (cardinality(winners) between 1 and 2 and array_position(winners,null) is null and btrim(winners[1]) <> '' and (cardinality(winners)=1 or (btrim(winners[2]) <> '' and lower(regexp_replace(btrim(winners[1]), '[[:space:]]+', '', 'g')) <> lower(regexp_replace(btrim(winners[2]), '[[:space:]]+', '', 'g'))))),
 sort_order integer not null check (sort_order between 1 and 10000),
 is_active boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table public.awards_winner_overrides (
 question_id uuid primary key references public.awards_questions(id) on delete cascade,
 winner_name text not null check (char_length(btrim(winner_name)) between 1 and 100),
 updated_at timestamptz not null default now()
);
alter table public.awards_special_awards enable row level security;
alter table public.awards_winner_overrides enable row level security;
revoke all on public.awards_special_awards, public.awards_winner_overrides from public, anon, authenticated;
grant select, insert, update, delete on public.awards_special_awards, public.awards_winner_overrides to authenticated;
create policy "awards admins manage special awards" on public.awards_special_awards for all to authenticated
 using ((select public.is_awards_admin())) with check ((select public.is_awards_admin()));
create policy "awards admins read overrides" on public.awards_winner_overrides for select to authenticated using ((select public.is_awards_admin()));
create policy "awards admins delete overrides" on public.awards_winner_overrides for delete to authenticated using ((select public.is_awards_admin()));
-- Invoker/RLS: count only real answers; only a tied first-place candidate is eligible.
create policy "awards admins insert valid overrides" on public.awards_winner_overrides for insert to authenticated
with check (
 (select public.is_awards_admin()) and exists(select 1 from public.awards_settings s where s.id=1 and not s.voting_open)
 and exists (
   select 1 from (
     select lower(regexp_replace(btrim(a.answer_name),'[[:space:]]+','','g')) as nominee, count(*) as votes
     from public.awards_answers a where a.question_id=awards_winner_overrides.question_id group by 1
   ) counts where nominee=lower(regexp_replace(btrim(awards_winner_overrides.winner_name),'[[:space:]]+','','g'))
   and votes=(select max(votes) from (select count(*) votes from public.awards_answers a where a.question_id=awards_winner_overrides.question_id group by lower(regexp_replace(btrim(a.answer_name),'[[:space:]]+','','g'))) totals)
   and 1 < (select count(*) from (select count(*) votes from public.awards_answers a where a.question_id=awards_winner_overrides.question_id group by lower(regexp_replace(btrim(a.answer_name),'[[:space:]]+','','g'))) totals where totals.votes=counts.votes)
 )
);
create policy "awards admins update valid overrides" on public.awards_winner_overrides for update to authenticated
using ((select public.is_awards_admin()))
with check (
 (select public.is_awards_admin()) and exists(select 1 from public.awards_settings s where s.id=1 and not s.voting_open)
 and exists (
   select 1 from (
     select lower(regexp_replace(btrim(a.answer_name),'[[:space:]]+','','g')) as nominee, count(*) as votes
     from public.awards_answers a where a.question_id=awards_winner_overrides.question_id group by 1
   ) counts where nominee=lower(regexp_replace(btrim(awards_winner_overrides.winner_name),'[[:space:]]+','','g'))
   and votes=(select max(votes) from (select count(*) votes from public.awards_answers a where a.question_id=awards_winner_overrides.question_id group by lower(regexp_replace(btrim(a.answer_name),'[[:space:]]+','','g'))) totals)
   and 1 < (select count(*) from (select count(*) votes from public.awards_answers a where a.question_id=awards_winner_overrides.question_id group by lower(regexp_replace(btrim(a.answer_name),'[[:space:]]+','','g'))) totals where totals.votes=counts.votes)
 )
);
commit;
