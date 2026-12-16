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
 and (category='all' or (category='mentions' and exists(select from public.mentions mn where mn.message_id=m.id and mn.recipient=auth.uid())) or (category='saved' and s.message_id is not null) or (category='pin' and p.message_id is not null))
 and (term='' or to_tsvector('simple',m.body) @@ websearch_to_tsquery('simple',left(term,200)))
 order by m.id desc limit 50
 )
 select page.*,(select count(*) from public.messages r where r.parent_id=page.id),
 coalesce((select jsonb_agg(info) from (select emoji,count(*) as total,bool_or(user_id=auth.uid()) as mine
 from public.reactions where message_id=page.id group by emoji order by emoji) info),'[]'::jsonb)
 from page order by page.id desc
$$;

commit;
