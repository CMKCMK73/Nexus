begin;
create or replace function public.timeline(c uuid,term text,category text,older bigint,root bigint)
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
 and (category='all' or (category='resources' and m.body ~* 'https://(drive|docs)[.]google[.]com/') or (category='mentions' and exists(select from public.mentions mn where mn.message_id=m.id and mn.recipient=auth.uid())) or (category='saved' and s.message_id is not null) or (category='pin' and p.message_id is not null))
 and (term='' or to_tsvector('simple',m.body) @@ websearch_to_tsquery('simple',left(term,200)))
 order by m.id desc limit 50
 )
 select page.*,(select count(*) from public.messages r where r.parent_id=page.id),
 coalesce((select jsonb_agg(info) from (select emoji,count(*) as total,bool_or(user_id=auth.uid()) as mine
 from public.reactions where message_id=page.id group by emoji order by emoji) info),'[]'::jsonb)
 from page order by page.id desc
$$;

create table public.channel_items(
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,conversation_id uuid not null,
 author uuid not null,kind text not null check(kind in ('Tasks','Events')),
 title text not null check(length(trim(title)) between 1 and 140),at_time timestamptz,
 done boolean not null default false,created_at timestamptz not null default now(),
 check(kind='Tasks' or (at_time is not null and not done)),
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id) on delete cascade,
 foreign key(workspace_id,author) references public.memberships on delete cascade
);
create index channel_items_by_date on public.channel_items(conversation_id,kind,at_time,created_at);
alter table public.channel_items enable row level security;
revoke all on public.channel_items from public,anon,authenticated;
grant select,insert(workspace_id,conversation_id,author,kind,title,at_time),update(done) on public.channel_items to authenticated;
create policy view_channel_items on public.channel_items for select to authenticated using(nexus_private.can_read(workspace_id,conversation_id));
create policy add_channel_items on public.channel_items for insert to authenticated with check(author=auth.uid() and nexus_private.writable(workspace_id,conversation_id));
create policy finish_channel_items on public.channel_items for update to authenticated using(kind='Tasks' and (author=auth.uid() or nexus_private.access_level(workspace_id)>=2) and nexus_private.writable(workspace_id,conversation_id));
create function public.team_channel(w uuid,title text,people uuid[]) returns uuid language plpgsql security invoker set search_path='' as $$
declare c uuid;
begin
 if coalesce(cardinality(people),0)<1 then raise insufficient_privilege;end if;
 c:=public.new_channel(w,title,true,people);
 perform public.room_settings(c,title,'Teams','',false,false,null,0);
 return c;
end $$;
revoke all on function public.team_channel from public,anon;
grant execute on function public.team_channel to authenticated;
commit;
