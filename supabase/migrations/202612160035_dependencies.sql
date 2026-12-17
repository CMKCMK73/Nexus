begin;
-- Only older tasks in exactly the same audience can be prerequisites.
-- The strict ordering makes cycles impossible, including concurrent edits.
alter table public.channel_items add column prerequisites uuid[] not null default '{}'
 check(cardinality(prerequisites)<=12 and (kind='Tasks' or cardinality(prerequisites)=0));
grant update(prerequisites) on public.channel_items to authenticated;
create function nexus_private.verify_dependencies() returns trigger language plpgsql
security definer set search_path='' as $$
declare n integer;finished boolean;
begin
 if cardinality(new.prerequisites)=0 then return new;end if;
 if cardinality(new.prerequisites)>12 then raise exception 'Too many prerequisites';end if;
 select count(*),bool_and(p.done) into n,finished from (
 select i.id,i.done from public.channel_items i where i.id=any(new.prerequisites)
 and i.workspace_id=new.workspace_id and i.kind='Tasks'
 and (i.created_at,i.id)<(new.created_at,new.id)
 and i.conversation_id is not distinct from new.conversation_id
 and (i.conversation_id is not null or i.author=new.author)
 order by i.id for share) p;
 if n<>cardinality(new.prerequisites) then raise insufficient_privilege; end if;
 if new.done and not finished and (not old.done or new.prerequisites is distinct from old.prerequisites)
 then raise exception 'Incomplete prerequisite';end if;
 new.prerequisites:=array(select id from unnest(new.prerequisites) id order by id);
 return new;
end $$;
revoke all on function nexus_private.verify_dependencies from public,anon,authenticated;
create trigger verify_dependencies before update of prerequisites,done,stage on public.channel_items
 for each row execute function nexus_private.verify_dependencies();

create function public.task_dependencies(task_id uuid,phrase text) returns table(id uuid,title text,done boolean,linked boolean)
language sql security invoker stable set search_path='' as $$
 select i.id,i.title,i.done,i.id=any(t.prerequisites)
 from public.channel_items t join public.channel_items i on i.workspace_id=t.workspace_id
 and i.conversation_id is not distinct from t.conversation_id and (i.created_at,i.id)<(t.created_at,t.id)
 where t.id=task_id and t.kind='Tasks' and i.kind='Tasks'
 and (i.id=any(t.prerequisites) or strpos(lower(i.title),lower(left(phrase,140)))>0)
 order by 4 desc,i.created_at desc,i.id desc limit 50
$$;
revoke all on function public.task_dependencies from public,anon;
grant execute on function public.task_dependencies to authenticated;
commit;
