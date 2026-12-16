begin;
alter table public.conversations add column category text not null default 'Channels' check(length(category)<=50),
 add column description text not null default '' check(length(description)<=300),
 add column archived boolean not null default false,add column announcements boolean not null default false,
 add column expires_at timestamptz,add column position int not null default 0,add column direct_key uuid[];
create unique index direct_once on public.conversations(workspace_id,direct_key) where direct_key is not null;
create table public.room_preferences(
 workspace_id uuid not null,conversation_id uuid,user_id uuid,favorite boolean not null,muted boolean not null,
 primary key(conversation_id,user_id),
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id) on delete cascade,
 foreign key(workspace_id,user_id) references public.memberships on delete cascade
);
alter table public.room_preferences enable row level security;
revoke all on public.room_preferences from public,anon,authenticated;
grant select,insert,update on public.room_preferences to authenticated;
create policy own_settings on public.room_preferences for all to authenticated
 using(user_id=auth.uid() and nexus_private.can_read(workspace_id,conversation_id))
 with check(user_id=auth.uid() and nexus_private.can_read(workspace_id,conversation_id));

create function public.direct(w uuid,people uuid[]) returns uuid language plpgsql security definer set search_path='' as $$
declare ids uuid[]; c uuid;
begin
 perform 1 from public.workspaces where id=w for update;
 select array_agg(distinct p order by p) into ids from unnest(array_append(people,auth.uid())) p;
 if cardinality(ids) not between 2 and 12 or exists(select from unnest(ids) p where not exists(select from public.memberships where workspace_id=w and user_id=p and status='active' and adult_verified_at is not null)) then raise insufficient_privilege;end if;
 select id into c from public.conversations where workspace_id=w and direct_key=ids;
 if found then return c;end if;
 insert into public.conversations(workspace_id,name,private,creator,category,direct_key) values(w,gen_random_uuid()::text,true,auth.uid(),'Direct messages',ids) returning id into c;
 insert into public.participants select w,c,p from unnest(ids) p;
 return c;
end $$;

create function public.room_settings(c uuid,title text,section text,details text,closed boolean,limited boolean,until_time timestamptz,ordering int)
returns void language plpgsql security definer set search_path='' as $$
declare room public.conversations;
begin
 select * into room from public.conversations where id=c for update;
 if not found or room.direct_key is not null or not nexus_private.can_read(room.workspace_id,c)
 or not (nexus_private.access_level(room.workspace_id)>=2 or (room.creator=auth.uid() and nexus_private.allowed(room.workspace_id,'channels'))) then raise insufficient_privilege;end if;
 update public.conversations set name=trim(title),category=coalesce(nullif(trim(section),''),'Channels'),description=trim(details),archived=closed,announcements=limited,expires_at=until_time,position=ordering where id=c;
 insert into public.settings_audit(workspace_id,actor,detail) values(room.workspace_id,auth.uid(),jsonb_build_object('room',c,'archived',closed,'restricted',limited));
end $$;

create function nexus_private.writable(w uuid,c uuid) returns boolean language sql stable security definer set search_path='' as $$
 select nexus_private.can_read(w,c) and exists(select from public.conversations r where r.id=c and not r.archived and (r.expires_at is null or r.expires_at>now())
 and (not r.announcements or nexus_private.access_level(w)>=2 or r.creator=auth.uid())
 and (r.direct_key is null or not exists(select from unnest(r.direct_key) p where not exists(select from public.memberships m where m.workspace_id=w and m.user_id=p and m.status='active' and m.adult_verified_at is not null))))
$$;
revoke all on function nexus_private.writable from public,anon;
grant execute on function nexus_private.writable to authenticated;
create function nexus_private.check_post() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not nexus_private.writable(new.workspace_id,new.conversation_id) then raise insufficient_privilege;end if;
 return new;
end $$;
create trigger enforce_post before insert on public.messages for each row execute function nexus_private.check_post();
revoke all on function nexus_private.check_post from public,anon;

create function public.rooms(w uuid) returns table(id uuid,name text,private boolean,unread boolean,category text,description text,archived boolean,announcements boolean,expires_at timestamptz,position_index int,people uuid[],direct boolean,favorite boolean,muted boolean,writable boolean,manager boolean)
language sql stable security invoker set search_path='' as $$
 select r.id,r.name,r.private,t.unread,r.category,r.description,r.archived,r.announcements,r.expires_at,r.position,
 case when r.private then array(select p.user_id from public.participants p where p.conversation_id=r.id) end,
 r.direct_key is not null,coalesce(pref.favorite,false),coalesce(pref.muted,false),nexus_private.writable(w,r.id),
 r.direct_key is null and (nexus_private.access_level(w)>=2 or (r.creator=auth.uid() and nexus_private.allowed(w,'channels')))
 from public.channels(w) t join public.conversations r on r.id=t.id
 left join public.room_preferences pref on pref.conversation_id=r.id and pref.user_id=auth.uid()
 order by r.archived,coalesce(pref.favorite,false) desc,r.category,r.position,r.name
$$;
revoke all on function public.direct,public.room_settings,public.rooms from public,anon;
grant execute on function public.direct,public.room_settings,public.rooms to authenticated;
commit;
