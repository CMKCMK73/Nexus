begin;
create table public.channel_posters(
 workspace_id uuid not null,conversation_id uuid,role_id uuid,
 primary key(conversation_id,role_id),
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id) on delete cascade,
 foreign key(workspace_id,role_id) references public.roles(workspace_id,id) on delete cascade
);
alter table public.channel_posters enable row level security;
revoke all on public.channel_posters from public,anon,authenticated;
grant select on public.channel_posters to authenticated;
create policy readers on public.channel_posters for select to authenticated using(nexus_private.can_read(workspace_id,conversation_id));
create or replace function nexus_private.writable(w uuid,c uuid) returns boolean language sql stable security definer set search_path='' as $$
 select nexus_private.can_read(w,c) and exists(select from public.conversations r where r.id=c and not r.archived and (r.expires_at is null or r.expires_at>now())
 and (not r.announcements or nexus_private.access_level(w)>=2 or r.creator=auth.uid() or exists(
 select from public.channel_posters p join public.assignments a on a.workspace_id=p.workspace_id and a.role_id=p.role_id
 where p.conversation_id=c and a.user_id=auth.uid()))
 and (r.direct_key is null or not exists(select from unnest(r.direct_key) p where not exists(select from public.memberships m where m.workspace_id=w and m.user_id=p and m.status='active' and m.adult_verified_at is not null))))
$$;

create function public.update_channel(c uuid,title text,section text,details text,closed boolean,limited boolean,until_time timestamptz,ordering int,posters uuid[])
returns void language plpgsql security definer set search_path='' as $$
declare w uuid;
begin
 perform public.room_settings(c,title,section,details,closed,limited,until_time,ordering);
 select workspace_id into strict w from public.conversations where id=c;
 delete from public.channel_posters where conversation_id=c;
 if limited then
 if exists(select from unnest(posters) p where not exists(select from public.roles r where r.workspace_id=w and r.id=p and kind not in ('admin','owner'))) then raise insufficient_privilege;end if;
 insert into public.channel_posters select distinct w,c,p from unnest(posters) p;
 end if;
 insert into public.settings_audit(workspace_id,actor,detail) values(w,auth.uid(),jsonb_build_object('channel',c,'posting_roles',case when limited then posters else '{}'::uuid[] end));
end $$;
revoke all on function public.update_channel from public,anon;
grant execute on function public.update_channel to authenticated;
-- Edits cannot bypass changed posting restrictions. Authors may still remove their own text.
create trigger check_message_edit before update of body on public.messages for each row when (not new.removed) execute function nexus_private.check_post();
commit;
