begin;
-- Read existing posts under the caller's message, conversation and mark policies.
-- No file index, Google metadata, credentials or duplicate permissions.
create function public.resource_posts(w uuid, query_text text, collection text, before_id bigint)
returns table(id bigint, channel_name text, body text, created_at timestamptz, saved boolean, pinned boolean)
language sql stable security invoker set search_path='' as $$
 select m.id, c.name, m.body, m.created_at, s.message_id is not null, p.message_id is not null
 from public.messages m
 join public.conversations c on c.id=m.conversation_id and c.workspace_id=m.workspace_id
 left join public.message_marks s on s.message_id=m.id and s.kind='saved' and s.user_id=auth.uid()
 left join public.message_marks p on p.message_id=m.id and p.kind='pin'
 where m.workspace_id=w and not m.removed and (before_id is null or m.id<before_id)
 and m.body ~* 'https://(drive|docs)[.]google[.]com/(document|presentation|spreadsheets|file|drive|forms)/(u/[0-9]+/)?(d|folders)/[a-zA-Z0-9_-]+'
 and (collection='recent' or (collection='saved' and s.message_id is not null)
 or (collection='pins' and p.message_id is not null) or (collection='others' and m.sender<>auth.uid()))
 and (query_text='' or to_tsvector('simple',m.body) @@ websearch_to_tsquery('simple',left(query_text,200))
 or strpos(lower(c.name),lower(left(query_text,200)))>0)
 order by m.id desc limit 25
$$;
revoke all on function public.resource_posts from public,anon;
grant execute on function public.resource_posts to authenticated;
commit;
