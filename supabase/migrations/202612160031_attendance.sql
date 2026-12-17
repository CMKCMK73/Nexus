begin;
create table public.attendance(
 workspace_id uuid not null,event_id uuid not null,person uuid not null,
 outcome text not null check(outcome in ('Present','Absent','Excused','Late')),
 recorded_by uuid not null, recorded_at timestamptz not null default clock_timestamp(),
 primary key(event_id,person),
 foreign key(workspace_id,event_id) references public.channel_items(workspace_id,id) on delete cascade,
 foreign key(workspace_id,person) references public.memberships on delete cascade,
 foreign key(workspace_id,recorded_by) references public.memberships on delete cascade
);
alter table public.attendance enable row level security;
revoke all on public.attendance from public,anon,authenticated;
grant select on public.attendance to authenticated;
create policy limited_attendance on public.attendance for select to authenticated using(
 exists(select from public.channel_items i where i.id=event_id and i.kind='Events' and i.conversation_id is not null
 and (i.author=auth.uid() or person=auth.uid() or nexus_private.access_level(i.workspace_id)>=2))
);

create function public.record_attendance(e uuid,member_id uuid,mark text) returns void
language plpgsql security definer set search_path='' as $$
declare item public.channel_items;
begin
 select * into item from public.channel_items where id=e and kind='Events' and conversation_id is not null for update;
 if not found or nexus_private.writable(item.workspace_id,item.conversation_id) is not true
 or (item.author<>auth.uid() and coalesce(nexus_private.access_level(item.workspace_id),0)<2)
 or not exists(select from public.memberships m join public.conversations c on c.workspace_id=m.workspace_id
 where c.id=item.conversation_id and m.user_id=member_id and m.status='active' and m.adult_verified_at is not null
 and (not c.private or exists(select from public.participants p where p.conversation_id=c.id and p.user_id=member_id)))
 then raise insufficient_privilege;end if;
 if mark is null then
 delete from public.attendance where event_id=e and person=member_id;
 else
 insert into public.attendance(workspace_id,event_id,person,outcome,recorded_by)
 values(item.workspace_id,e,member_id,mark,auth.uid())
 on conflict(event_id,person) do update set outcome=excluded.outcome,recorded_by=excluded.recorded_by,recorded_at=excluded.recorded_at;
 end if;
end $$;
revoke all on function public.record_attendance from public,anon;
grant execute on function public.record_attendance to authenticated;
commit;
