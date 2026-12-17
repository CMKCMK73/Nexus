begin;
create table public.coaching_entries(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null,
 conversation_id uuid not null,
 learner uuid not null,
 coach uuid not null,
 kind text not null check(kind in ('Submission','Feedback','Goal','Ballot')),
 subject text not null check(length(trim(subject)) between 1 and 140),
 notes text not null check(length(trim(notes)) between 1 and 4000),
 link text check(length(link)<=2048 and link ~ '^https://(docs|drive)[.]google[.]com/'),
 previous uuid references public.coaching_entries on delete cascade,
 created_at timestamptz not null default clock_timestamp(),
 check(learner<>coach),
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id) on delete cascade,
 foreign key(workspace_id,learner) references public.memberships on delete cascade,
 foreign key(workspace_id,coach) references public.memberships on delete cascade
);
create index coach_inbox on public.coaching_entries(conversation_id,coach,created_at desc);
create index learner_inbox on public.coaching_entries(conversation_id,learner,created_at desc);
alter table public.coaching_entries enable row level security;
revoke all on public.coaching_entries from public,anon,authenticated;
grant select on public.coaching_entries to authenticated;

create function nexus_private.team_coach(w uuid,c uuid,person uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select nexus_private.can_read(w,c) and exists(select from public.assignments a join public.roles r on r.workspace_id=a.workspace_id and r.id=a.role_id
 join public.participants p on p.workspace_id=w and p.conversation_id=c and p.user_id=a.user_id
 join public.memberships m on m.workspace_id=w and m.user_id=p.user_id
 where a.workspace_id=w and a.user_id=person and r.kind='coach' and m.status='active' and m.adult_verified_at is not null)
$$;
revoke all on function nexus_private.team_coach from public,anon;
grant execute on function nexus_private.team_coach to authenticated;
create policy coaching_pair on public.coaching_entries for select to authenticated using(
 nexus_private.can_read(workspace_id,conversation_id) and (learner=auth.uid() or
 (coach=auth.uid() and nexus_private.team_coach(workspace_id,conversation_id,coach) and exists(
 select from public.participants p join public.memberships m using(workspace_id,user_id) where p.conversation_id=coaching_entries.conversation_id and p.user_id=learner and m.status='active'))));
create function public.add_coaching(c uuid,mentor uuid,category text,title text,body text,drive text,prior uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare w uuid; author uuid:=auth.uid(); student uuid:=auth.uid(); prev public.coaching_entries; entry uuid;
begin
 select workspace_id into w from public.conversations r where id=c and private and r.category='Teams' and direct_key is null;
 if w is null or nexus_private.writable(w,c) is not true or not nexus_private.team_coach(w,c,mentor) then raise insufficient_privilege;end if;
 if prior is not null then
 select * into prev from public.coaching_entries where id=prior and conversation_id=c and coach=mentor and kind='Submission';
 if not found then raise insufficient_privilege;end if;
 if category='Feedback' and author=mentor then student:=prev.learner;
 elsif category<>'Submission' or author<>prev.learner then raise insufficient_privilege;end if;
 elsif category='Feedback' then raise insufficient_privilege;end if;
 if not exists(select from public.participants p join public.memberships m using(workspace_id,user_id)
 where p.conversation_id=c and p.user_id=student and m.status='active' and m.adult_verified_at is not null) then raise insufficient_privilege;end if;
 insert into public.coaching_entries(workspace_id,conversation_id,learner,coach,kind,subject,notes,link,previous)
 values(w,c,student,mentor,category,trim(title),trim(body),drive,prior) returning id into entry;
 return entry;
end $$;
revoke all on function public.add_coaching from public,anon;
grant execute on function public.add_coaching to authenticated;
commit;
