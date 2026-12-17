begin;
create index workspace_activity_date on public.messages(workspace_id,created_at) where not removed;
create function public.workspace_activity(w uuid,days int)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare since_time timestamptz;
begin
 if days is null or days not in (7,30,90) or nexus_private.access_level(w)<2 then raise insufficient_privilege;end if;
 since_time:=now()-make_interval(days=>days);
 return (
 with shared as (select id from public.conversations where workspace_id=w and not private and direct_key is null),
 posts as (select m.sender,m.parent_id from public.messages m join shared c on c.id=m.conversation_id
 where m.workspace_id=w and m.created_at>=since_time and not m.removed),
 items as (select i.kind from public.channel_items i join shared c on c.id=i.conversation_id where i.workspace_id=w and i.created_at>=since_time)
 select jsonb_build_object(
 'as_of',now(),'days',days,
 'members',(select count(*) from public.memberships where workspace_id=w and status='active'),
 'pending',(select count(*) from public.memberships where workspace_id=w and status='pending'),
 'channels',(select count(*) from shared),
 'messages',(select count(*) from posts),
 'contributors',(select count(distinct sender) from posts),
 'replies',(select count(*) from posts where parent_id is not null),
 'tasks',(select count(*) from items where kind='Tasks'),
 'events',(select count(*) from items where kind='Events')
 ));
end $$;
revoke all on function public.workspace_activity from public,anon;
grant execute on function public.workspace_activity to authenticated;
commit;
