begin;
create index item_search on public.channel_items using gin(to_tsvector('simple',title));
create index recent_messages_by_workspace on public.messages(workspace_id,id desc) where not removed;

create function public.workspace_digest(w uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'unread', coalesce((select jsonb_agg(u) from (
   select id,name,direct,people from public.rooms(w)
   where unread and not archived and not muted order by favorite desc,name limit 8
 ) u),'[]'),
 'announcements',coalesce((select jsonb_agg(a) from (
  select m.id,left(m.body,180) as body,c.name from public.messages m
  join public.conversations c on c.id=m.conversation_id
  where m.workspace_id=w and c.announcements and not c.archived and not m.removed
  and m.parent_id is null order by m.id desc limit 4
 ) a),'[]'),
 'tasks',coalesce((select jsonb_agg(t) from (
  select id,title,at_time,priority from public.channel_items
  where workspace_id=w and kind='Tasks' and not done
  and (author=auth.uid() or auth.uid()=any(assignees)) order by at_time,created_at limit 6
 ) t),'[]'),
 'events',coalesce((select jsonb_agg(e) from (
  select id,title,at_time from public.channel_items
  where workspace_id=w and kind='Events' and at_time>=now() order by at_time limit 6
 ) e),'[]'))
$$;

create function public.find_content(w uuid, phrase text, section text, skip_rows int)
returns table(kind text, target text, summary text, source text, posted timestamptz)
language sql stable security invoker set search_path='' as $$
 with q as (select trim(left(phrase,160)) as term)
 select found.* from (
  select case when c.category='Teams' then 'Team' else 'Channel' end as kind,c.id::text target,c.name as summary,c.category as source,null::timestamptz as posted
  from public.conversations c,q where c.workspace_id=w and c.direct_key is null
    and section in ('All','Channels') and q.term<>'' and strpos(lower(c.name),lower(q.term))>0
  union all
  select 'Message',m.id::text,left(m.body,240),case when c.direct_key is null then c.name else 'Direct message' end,m.created_at
  from public.messages m join public.conversations c on c.id=m.conversation_id cross join q
  where m.workspace_id=w and not m.removed and section in ('All','Saved','Messages','Resources')
   and (section<>'Saved' or exists(select from public.message_marks k where k.message_id=m.id and k.kind='saved' and k.user_id=auth.uid()))
   and (section<>'Resources' or m.body ~* 'https://(docs|drive)[.]google[.]com/')
   and ((q.term='' and section in ('Saved','Resources')) or to_tsvector('simple',m.body) @@ websearch_to_tsquery('simple',q.term))
  union all
  select i.kind,i.id::text,i.title,case when i.conversation_id is null then 'Personal' when c.direct_key is not null then 'Direct message' else c.name end,i.created_at
  from public.channel_items i left join public.conversations c on c.id=i.conversation_id cross join q
  where i.workspace_id=w and (section in ('All',i.kind) or (section='Resources' and i.drive_url is not null))
   and ((section='Resources' and q.term='') or to_tsvector('simple',i.title) @@ websearch_to_tsquery('simple',q.term))
 ) found order by found.posted desc,found.kind,found.target limit 21 offset greatest(0,skip_rows)
$$;
revoke all on function public.workspace_digest, public.find_content from public,anon;
grant execute on function public.workspace_digest, public.find_content to authenticated;
commit;
