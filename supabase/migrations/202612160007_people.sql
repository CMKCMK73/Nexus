begin;
alter table public.roles add column grants text[] not null default '{}' check(grants <@ array['channels','pins','broadcast']);
create function nexus_private.allowed(w uuid, capability text) returns boolean language sql stable security definer set search_path='' as $$
 select nexus_private.access_level(w)>=2 or (nexus_private.access_level(w)>0 and exists(
 select from public.assignments a join public.roles r on r.workspace_id=a.workspace_id and r.id=a.role_id
 where a.workspace_id=w and a.user_id=auth.uid() and capability=any(r.grants)))
$$;
revoke all on function nexus_private.allowed from public,anon;
grant execute on function nexus_private.allowed to authenticated;
create function public.configure_role(w uuid,label text,permissions text[]) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.workspaces where id=w for update;
 if nexus_private.access_level(w)<>3 or lower(trim(label)) in ('owner','admin','coach','guest','student','parent','board') then raise insufficient_privilege; end if;
 insert into public.roles(workspace_id,name,grants) values(w,trim(label),permissions)
 on conflict(workspace_id,name) do update set grants=excluded.grants where roles.kind='custom';
 insert into public.settings_audit(workspace_id,actor,detail) values(w,auth.uid(),jsonb_build_object('role',label,'permissions',permissions));
end $$;
create or replace function public.new_channel(w uuid,title text,restricted boolean,people uuid[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare c uuid;
begin
 perform 1 from public.workspaces where id=w for update;
 if not nexus_private.allowed(w,'channels') then raise insufficient_privilege; end if;
 insert into public.conversations(workspace_id,name,private,creator) values(w,trim(title),restricted,auth.uid()) returning id into c;
 if restricted then
 if exists(select from unnest(people) p where not exists(select from public.memberships where workspace_id=w and user_id=p and status='active')) then raise insufficient_privilege; end if;
 insert into public.participants select distinct w,c,p from unnest(array_append(people,auth.uid())) p;
 end if;
 insert into public.settings_audit(workspace_id,actor,detail) values(w,auth.uid(),jsonb_build_object('created',c));
 return c;
end $$;

create or replace function public.mark_message(mid bigint,category text,enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare w uuid; c uuid;
begin
 select workspace_id,conversation_id into w,c from public.messages where id=mid and not removed;
 if not found or not nexus_private.can_read(w,c) or category not in ('saved','pin') or category is null or enabled is null
 or (category='pin' and not nexus_private.allowed(w,'pins')) then raise insufficient_privilege; end if;
 if enabled then insert into public.message_marks(message_id,user_id,kind) values(mid,auth.uid(),category) on conflict do nothing;
 else delete from public.message_marks where message_id=mid and kind=category and (category='pin' or user_id=auth.uid()); end if;
 if category='pin' then
 insert into public.settings_audit(workspace_id,actor,detail) values(w,auth.uid(),jsonb_build_object('message',mid,'pinned',enabled));
 end if;
end $$;


create table public.family_links(
 workspace_id uuid not null, requester uuid not null, recipient uuid not null, confirmed boolean not null default false,
 primary key(workspace_id,requester,recipient),check(requester<>recipient),
 foreign key(workspace_id,requester) references public.memberships on delete cascade,
 foreign key(workspace_id,recipient) references public.memberships on delete cascade
);
create unique index family_pair on public.family_links(workspace_id,least(requester,recipient),greatest(requester,recipient));
alter table public.family_links enable row level security;
revoke all on public.family_links from public,anon,authenticated;
grant select on public.family_links to authenticated;
create policy parties on public.family_links for select to authenticated using(nexus_private.access_level(workspace_id)>0 and auth.uid() in(requester,recipient));
create function public.family(w uuid,person uuid,operation text) returns void language plpgsql security definer set search_path='' as $$
begin
 if nexus_private.access_level(w)=0 or auth.uid()=person then raise insufficient_privilege; end if;
 if operation='remove' then
 delete from public.family_links where workspace_id=w and auth.uid() in(requester,recipient) and person in(requester,recipient);
 elsif not exists(select from public.memberships where workspace_id=w and user_id=person and status='active') then raise insufficient_privilege;
 elsif operation='request' then insert into public.family_links values(w,auth.uid(),person,false);
 elsif operation='accept' then update public.family_links set confirmed=true where workspace_id=w and requester=person and recipient=auth.uid() and not confirmed;
 else raise insufficient_privilege; end if;
 if not found then raise insufficient_privilege; end if;
end $$;
create table public.contacts(
 workspace_id uuid,user_id uuid,contact text not null check(length(contact)<=150),
 visibility text not null check(visibility in ('private','family','workspace')),
 primary key(workspace_id,user_id),foreign key(workspace_id,user_id) references public.memberships on delete cascade
);
alter table public.contacts enable row level security;
revoke all on public.contacts from public,anon,authenticated;
grant select,insert,update on public.contacts to authenticated;
create policy self on public.contacts for all to authenticated using(user_id=auth.uid() and nexus_private.access_level(workspace_id)>0)
 with check(user_id=auth.uid() and nexus_private.access_level(workspace_id)>0);
create policy consent on public.contacts for select to authenticated using(
 nexus_private.access_level(workspace_id)>0 and exists(select from public.memberships m where m.workspace_id=contacts.workspace_id and m.user_id=contacts.user_id and m.status='active')
 and (visibility='workspace' or (visibility='family' and exists(select from public.family_links f where f.workspace_id=contacts.workspace_id and f.confirmed and contacts.user_id in(f.requester,f.recipient) and auth.uid() in(f.requester,f.recipient)))));
alter table public.memberships add column avatar text not null default '' check(avatar in ('','🌊','🎙️','📚','🏆','🎭','🦉')),
 add column team text not null default '' check(length(team)<=60),add column event_name text not null default '' check(length(event_name)<=60);
grant select(avatar,team,event_name),update(avatar,team,event_name) on public.memberships to authenticated;
revoke all on function public.configure_role,public.family from public,anon;
grant execute on function public.configure_role,public.family to authenticated;
commit;
