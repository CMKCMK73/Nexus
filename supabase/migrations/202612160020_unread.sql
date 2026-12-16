begin;
create or replace function public.channels(w uuid) returns table(id uuid,name text,private boolean,unread boolean)
language sql stable security invoker set search_path='' as $$
 select c.id,c.name,c.private,exists(select from public.messages m where m.conversation_id=c.id
 and not m.removed and m.sender<>auth.uid() and m.id>coalesce(r.last_id,0))
 from public.conversations c left join public.read_states r on c.id=r.conversation_id
 where c.workspace_id=w order by c.name
$$;
commit;
