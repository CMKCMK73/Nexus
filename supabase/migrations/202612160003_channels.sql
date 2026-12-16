begin;
create table public.conversations(
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces,
 name text not null check(length(trim(name)) between 1 and 60), private boolean not null,
 creator uuid not null, foreign key(workspace_id,creator) references public.memberships,
 unique(workspace_id,id), unique(workspace_id,name)
);
create table public.participants(
 workspace_id uuid, conversation_id uuid,user_id uuid,
 primary key(conversation_id,user_id),
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id),
 foreign key(workspace_id,user_id) references public.memberships
);
create function nexus_private.can_read(w uuid,c uuid) returns boolean
language sql security definer stable set search_path='' as $$
 select nexus_private.access_level(w)>0 and exists(select from public.conversations
 where id=c and workspace_id=w and (not private or exists(select from public.participants where conversation_id=c and user_id=auth.uid())))
$$;
revoke all on function nexus_private.can_read from public,anon;
grant execute on function nexus_private.can_read to authenticated;
create table public.messages(
 id bigint generated always as identity primary key, workspace_id uuid not null, conversation_id uuid not null,
 sender uuid not null, request_id uuid not null, body text not null check(length(trim(body)) between 1 and 4000),
 created_at timestamptz not null default clock_timestamp(),
 foreign key(workspace_id,sender) references public.memberships,
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id),
 unique(conversation_id,sender,request_id)
);
create index conversation_history on public.messages(conversation_id,id desc);
create index send_activity on public.messages(sender,created_at desc);
create table public.read_states(
 workspace_id uuid not null, conversation_id uuid, user_id uuid, last_id bigint not null,
 primary key(conversation_id,user_id),
 foreign key(workspace_id,user_id) references public.memberships,
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id)
);
alter table public.conversations enable row level security;
alter table public.participants enable row level security;
alter table public.messages enable row level security;
alter table public.read_states enable row level security;
revoke all on public.conversations,public.participants,public.messages,public.read_states from public,anon,authenticated;
grant select on public.conversations,public.participants,public.messages,public.read_states to authenticated;
create policy discover on public.conversations for select to authenticated using(nexus_private.can_read(workspace_id,id));
create policy roster on public.participants for select to authenticated using(nexus_private.can_read(workspace_id,conversation_id));
create policy history on public.messages for select to authenticated using(nexus_private.can_read(workspace_id,conversation_id));
create policy own_progress on public.read_states for select to authenticated using(user_id=auth.uid() and nexus_private.can_read(workspace_id,conversation_id));
create function public.new_channel(w uuid,title text,restricted boolean,people uuid[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare c uuid;
begin
 perform 1 from public.workspaces where id=w for update;
 if nexus_private.access_level(w)<2 then raise insufficient_privilege; end if;
 insert into public.conversations(workspace_id,name,private,creator) values(w,trim(title),restricted,auth.uid()) returning id into c;
 if restricted then
 if exists(select from unnest(people) p where not exists(select from public.memberships where workspace_id=w and user_id=p and status='active')) then raise insufficient_privilege; end if;
 insert into public.participants select distinct w,c,p from unnest(array_append(people,auth.uid())) p;
 end if;
 insert into public.settings_audit(workspace_id,actor,detail) values(w,auth.uid(),jsonb_build_object('created',c));
 return c;
end $$;
create function public.post_message(w uuid,c uuid,token uuid,content text) returns bigint
language plpgsql security definer set search_path='' as $$
declare seq bigint;
begin
 perform 1 from public.memberships where workspace_id=w and user_id=auth.uid() and status='active' for update;
 if not found or not nexus_private.can_read(w,c) then raise insufficient_privilege; end if;
 perform 1 from public.conversations where id=c for update;
 select id into seq from public.messages where conversation_id=c and sender=auth.uid() and request_id=token;
 if found then return seq; end if;
 if (select count(*) from public.messages where sender=auth.uid() and created_at>clock_timestamp()-interval '10 seconds')>=15 then raise exception 'Slow down'; end if;
 insert into public.messages(workspace_id,conversation_id,sender,request_id,body)
 values(w,c,auth.uid(),token,trim(content)) returning id into seq;
 return seq;
end $$;
create function public.mark_read(w uuid,c uuid,seen bigint) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not nexus_private.can_read(w,c) or not exists(select from public.messages where conversation_id=c and id=seen) then raise insufficient_privilege; end if;
 insert into public.read_states values(w,c,auth.uid(),seen)
 on conflict(conversation_id,user_id) do update set last_id=greatest(excluded.last_id,public.read_states.last_id);
end $$;
create function public.channels(w uuid) returns table(id uuid,name text,private boolean,unread boolean)
language sql stable security invoker set search_path='' as $$
 select c.id,c.name,c.private,exists(select from public.messages m where m.conversation_id=c.id
 and m.sender<>auth.uid() and m.id>coalesce(r.last_id,0))
 from public.conversations c left join public.read_states r on c.id=r.conversation_id
 where c.workspace_id=w order by c.name
$$;
revoke all on function public.new_channel,public.post_message,public.mark_read,public.channels from public,anon;
grant execute on function public.new_channel,public.post_message,public.mark_read,public.channels to authenticated;
alter publication supabase_realtime add table public.messages;
commit;
