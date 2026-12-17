begin;
-- One opt-in feed per person and workspace. Only a fingerprint is stored.
create table nexus_private.calendar_links(
 workspace_id uuid, person uuid, fingerprint text not null unique check(fingerprint ~ '^[0-9a-f]{64}$'),
 conversation_id uuid, expires_at timestamptz not null,
 primary key(workspace_id,person),
 foreign key(workspace_id,person) references public.memberships on delete cascade,
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id) on delete cascade
);
alter table nexus_private.calendar_links enable row level security;
revoke all on nexus_private.calendar_links from public,anon,authenticated,service_role;

create function public.configure_calendar(w uuid,operation text,c uuid,hash_value text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if operation='revoke' then
 delete from nexus_private.calendar_links where workspace_id=w and person=auth.uid();
 return null;
 end if;
 if nexus_private.access_level(w)<1 then raise insufficient_privilege;end if;
 if operation='replace' then
 if c is not null and (nexus_private.can_read(w,c) is not true or not exists(
 select from public.conversations where id=c and not archived and direct_key is null and (expires_at is null or expires_at>now())))
 then raise insufficient_privilege;end if;
 insert into nexus_private.calendar_links values(w,auth.uid(),hash_value,c,now()+interval '90 days')
 on conflict(workspace_id,person) do update set fingerprint=excluded.fingerprint,conversation_id=excluded.conversation_id,expires_at=excluded.expires_at;
 elsif operation is distinct from 'status' then raise insufficient_privilege;end if;
 return (select jsonb_build_object('expires',expires_at,'channel',conversation_id) from nexus_private.calendar_links
 where workspace_id=w and person=auth.uid() and expires_at>now());
end $$;
create function public.read_calendar(hash_value text) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_agg(e) from (
 select i.id,i.title,i.at_time,i.created_at from public.channel_items i
 where i.workspace_id=l.workspace_id and i.kind='Events'
 and ((l.conversation_id is null and i.conversation_id is null and i.author=l.person) or i.conversation_id=l.conversation_id)
 and i.at_time>=now()-interval '30 days' and i.at_time<now()+interval '1 year'
 order by i.at_time,i.id limit 1001
 ) e),'[]')
 from nexus_private.calendar_links l join public.memberships m on m.workspace_id=l.workspace_id and m.user_id=l.person
 where l.fingerprint=hash_value and l.expires_at>now() and m.status='active' and m.adult_verified_at is not null
 and (l.conversation_id is null or exists(select from public.conversations c where c.id=l.conversation_id and c.workspace_id=l.workspace_id
 and c.direct_key is null and not c.archived and (c.expires_at is null or c.expires_at>now())
 and (not c.private or exists(select from public.participants p where p.conversation_id=c.id and p.user_id=l.person))))
$$;
create function nexus_private.cancel_calendar() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='memberships' then
 delete from nexus_private.calendar_links where workspace_id=old.workspace_id and person=old.user_id;
 else
 delete from nexus_private.calendar_links where conversation_id=old.conversation_id and person=old.user_id;
 end if;
 return null;
end $$;
create trigger calendar_off after update of status on public.memberships for each row when (new.status<>'active') execute function nexus_private.cancel_calendar();
create trigger calendar_leave after delete on public.participants for each row execute function nexus_private.cancel_calendar();
revoke all on function public.configure_calendar,public.read_calendar,nexus_private.cancel_calendar from public,anon,authenticated,service_role;
grant execute on function public.configure_calendar to authenticated;
grant execute on function public.read_calendar to service_role;
commit;
