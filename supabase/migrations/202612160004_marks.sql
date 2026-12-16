begin;
create index message_search on public.messages using gin(to_tsvector('simple',body));
create table public.message_marks (
 message_id bigint references public.messages not null,
 user_id uuid references auth.users not null,
 kind text not null check(kind in ('saved','pin')),
 created_at timestamptz not null default now(),
 primary key(message_id,user_id,kind)
);
create unique index shared_pin on public.message_marks(message_id) where kind='pin';
create index my_saves on public.message_marks(user_id,kind,message_id);
alter table public.message_marks enable row level security;
revoke all on public.message_marks from public,anon,authenticated;
grant select on public.message_marks to authenticated;
create policy read_marks on public.message_marks for select to authenticated using(
 (kind='pin' or user_id=auth.uid()) and exists(select from public.messages where id=message_id)
);
create function public.mark_message(mid bigint,category text,enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare w uuid; c uuid;
begin
 select workspace_id,conversation_id into w,c from public.messages where id=mid;
 if not found or not nexus_private.can_read(w,c) or category not in ('saved','pin') or category is null or enabled is null
 or (category='pin' and nexus_private.access_level(w)<2) then raise insufficient_privilege; end if;
 if enabled then insert into public.message_marks(message_id,user_id,kind) values(mid,auth.uid(),category) on conflict do nothing;
 else delete from public.message_marks where message_id=mid and kind=category and (category='pin' or user_id=auth.uid()); end if;
 if category='pin' then
 insert into public.settings_audit(workspace_id,actor,detail) values(w,auth.uid(),jsonb_build_object('message',mid,'pinned',enabled));
 end if;
end $$;
create function public.channel_history(c uuid, term text, category text, older bigint)
returns table(id bigint,sender uuid,body text,created_at timestamptz,saved boolean,pinned boolean)
language sql stable security invoker set search_path='' as $$
 select m.id,m.sender,m.body,m.created_at,s.message_id is not null,p.message_id is not null
 from public.messages m
 left join public.message_marks s on s.message_id=m.id and s.kind='saved' and s.user_id=auth.uid()
 left join public.message_marks p on p.message_id=m.id and p.kind='pin'
 where m.conversation_id=c and (older is null or m.id<older)
 and (category='all' or (category='saved' and s.message_id is not null) or (category='pin' and p.message_id is not null))
 and (term='' or to_tsvector('simple',m.body) @@ websearch_to_tsquery('simple',left(term,200)))
 order by m.id desc limit 50
$$;
revoke all on function public.mark_message,public.channel_history from public,anon;
grant execute on function public.mark_message,public.channel_history to authenticated;
commit;
