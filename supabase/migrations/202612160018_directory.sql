begin;
create unlogged table nexus_private.workspace_activity(
 workspace_id uuid, person uuid, session_id uuid, valid_until timestamptz not null,
 primary key(workspace_id,person,session_id),
 foreign key(workspace_id,person) references public.memberships on delete cascade
);
revoke all on nexus_private.workspace_activity from public,anon,authenticated;
create function public.workspace_presence(w uuid,tab uuid,visible boolean) returns table(member_id uuid)
language plpgsql security definer set search_path='' as $$
begin
 if nexus_private.access_level(w)<1 then raise insufficient_privilege;end if;
 if visible then
 insert into nexus_private.workspace_activity values(w,auth.uid(),tab,now()+interval '50 seconds')
 on conflict(workspace_id,person,session_id) do update set valid_until=excluded.valid_until;
 else
 delete from nexus_private.workspace_activity where workspace_id=w and person=auth.uid() and session_id=tab;
 end if;
 return query select distinct p.person from nexus_private.workspace_activity p
 join public.memberships m on m.user_id=p.person and m.workspace_id=w
 where p.workspace_id=w and m.status='active' and p.valid_until>now();
end $$;
revoke all on function public.workspace_presence from public,anon;
grant execute on function public.workspace_presence to authenticated;
select cron.schedule('nexus-expire-workspace-activity','* * * * *','delete from nexus_private.workspace_activity where valid_until<now()');
commit;
