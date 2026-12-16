begin;
alter table public.messages add constraint channel_message unique(conversation_id,id);
alter table public.messages add column parent_id bigint, add column reaction_version bigint not null default 0,
 add foreign key(conversation_id,parent_id) references public.messages(conversation_id,id);
create index on public.messages(parent_id,id) where parent_id is not null;
create table public.reactions(
 message_id bigint references public.messages, user_id uuid references auth.users,
 emoji text check(emoji in ('👍','❤️','🎉','✅','👀')),
 primary key(message_id,user_id,emoji)
);
alter table public.reactions enable row level security;
revoke all on public.reactions from public,anon,authenticated;
grant select on public.reactions to authenticated;
create policy visible_reactions on public.reactions for select to authenticated using(
 exists(select from public.messages where id=message_id)
);
create function public.react(mid bigint,symbol text,enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare w uuid; c uuid;
begin
 select workspace_id,conversation_id into w,c from public.messages where id=mid;
 if not found or not nexus_private.can_read(w,c) or enabled is null then raise insufficient_privilege; end if;
 if enabled then insert into public.reactions values(mid,auth.uid(),symbol) on conflict do nothing;
 else delete from public.reactions where message_id=mid and user_id=auth.uid() and emoji=symbol; end if;
 if found then update public.messages set reaction_version=reaction_version+1 where id=mid; end if;
end $$;
create function public.send_to_channel(w uuid,c uuid,token uuid,content text,root bigint) returns bigint
language plpgsql security definer set search_path='' as $$
declare seq bigint;
begin
 perform 1 from public.memberships where workspace_id=w and user_id=auth.uid() and status='active' for update;
 if not found or not nexus_private.can_read(w,c) then raise insufficient_privilege; end if;
 perform 1 from public.conversations where id=c for update;
 if root is not null and not exists(select from public.messages where conversation_id=c and id=root and parent_id is null) then raise insufficient_privilege; end if;
 select id into seq from public.messages where conversation_id=c and sender=auth.uid() and request_id=token;
 if found then return seq; end if;
 if (select count(*) from public.messages where sender=auth.uid() and created_at>clock_timestamp()-interval '10 seconds')>=15 then raise exception 'Slow down'; end if;
 insert into public.messages(workspace_id,conversation_id,sender,request_id,body,parent_id)
 values(w,c,auth.uid(),token,trim(content),root) returning id into seq;
 return seq;
end $$;

create or replace function public.post_message(w uuid,c uuid,token uuid,content text) returns bigint
language sql security invoker set search_path='' as $$
 select public.send_to_channel(w,c,token,content,null)
$$;
create function public.timeline(c uuid,term text,category text,older bigint,root bigint)
returns table(id bigint,sender uuid,body text,created_at timestamptz,saved boolean,pinned boolean,
 parent_id bigint,replies bigint,reactions jsonb)
language sql stable security invoker set search_path='' as $$
 with page as materialized (
 select m.id,m.sender,m.body,m.created_at,s.message_id is not null as saved,p.message_id is not null as pinned,m.parent_id
 from public.messages m
 left join public.message_marks s on s.message_id=m.id and s.kind='saved' and s.user_id=auth.uid()
 left join public.message_marks p on p.message_id=m.id and p.kind='pin'
 where m.conversation_id=c and (older is null or m.id<older)
 and (root is null or m.parent_id=root or m.id=root)
 and (category='all' or (category='saved' and s.message_id is not null) or (category='pin' and p.message_id is not null))
 and (term='' or to_tsvector('simple',m.body) @@ websearch_to_tsquery('simple',left(term,200)))
 order by m.id desc limit 50
 )
 select page.*,(select count(*) from public.messages r where r.parent_id=page.id),
 coalesce((select jsonb_agg(info) from (select emoji,count(*) as total,bool_or(user_id=auth.uid()) as mine
 from public.reactions where message_id=page.id group by emoji order by emoji) info),'[]'::jsonb)
 from page order by page.id desc
$$;
revoke all on function public.react,public.timeline,public.send_to_channel from public,anon;
grant execute on function public.react,public.timeline,public.send_to_channel to authenticated;
commit;
