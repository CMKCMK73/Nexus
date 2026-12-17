begin;
create table public.tournament_plans(
 conversation_id uuid primary key references public.conversations on delete cascade,
 registration text not null check(length(trim(registration)) between 1 and 1200),
 travel text not null check(length(travel)<=1200),
 deadline timestamptz not null,
 venue text not null check(length(venue)<=200),
 reference text check(length(reference)<=2048 and reference ~ '^https://(drive|docs)[.]google[.]com/'),
 revision int not null default 1
);
alter table public.tournament_plans enable row level security;
revoke all on public.tournament_plans from public,anon,authenticated;
grant select on public.tournament_plans to authenticated;
create policy team_plan on public.tournament_plans for select to authenticated using(exists(
 select from public.conversations r where r.id=conversation_id and r.private and r.category='Teams' and r.direct_key is null));
create function public.save_tournament(c uuid,instructions text,trip text,cutoff timestamptz,location_name text,drive text,expected int)
returns void language plpgsql security definer set search_path='' as $$
declare r public.conversations;
begin
 select * into r from public.conversations where id=c and private and category='Teams' and direct_key is null for update;
 if not found or nexus_private.writable(r.workspace_id,c) is not true or
 not(nexus_private.access_level(r.workspace_id)>=2 or (r.creator=auth.uid() and nexus_private.allowed(r.workspace_id,'channels')))
 then raise insufficient_privilege;end if;
 if expected=0 then
 insert into public.tournament_plans(conversation_id,registration,travel,deadline,venue,reference)
 values(c,trim(instructions),trim(trip),cutoff,trim(location_name),drive);
 else
 update public.tournament_plans set registration=trim(instructions),travel=trim(trip),deadline=cutoff,venue=trim(location_name),reference=drive,revision=revision+1
 where conversation_id=c and revision=expected;
 if not found then raise exception 'Stale plan';end if;
 end if;
 insert into public.settings_audit(workspace_id,actor,detail) values(r.workspace_id,auth.uid(),jsonb_build_object('tournament',c,'revision',expected+1));
end $$;
revoke all on function public.save_tournament from public,anon;
grant execute on function public.save_tournament to authenticated;
commit;
