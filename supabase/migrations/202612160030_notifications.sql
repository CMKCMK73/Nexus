begin;
create table public.inbox_preferences(
 workspace_id uuid,
 user_id uuid default auth.uid(),
 categories text[] not null default array['Mention','Direct message','Reply','Announcement','Task assignment','Task due','Event reminder'],
 quiet_start time,
 quiet_end time,
 snooze_until timestamptz,
 seen_through timestamptz,
 primary key(workspace_id,user_id),
 foreign key(workspace_id,user_id) references public.memberships on delete cascade,
 check(cardinality(categories)<=8 and categories <@ array['Mention','Direct message','Reply','Announcement','Task assignment','Task due','Event reminder','Channel activity']),
 check((quiet_start is null and quiet_end is null) or (quiet_start is not null and quiet_end is not null and quiet_start<>quiet_end))
);
alter table public.inbox_preferences enable row level security;
revoke all on public.inbox_preferences from public,anon,authenticated;
grant select,insert,update on public.inbox_preferences to authenticated;
create policy inbox_owner on public.inbox_preferences for all to authenticated
using(user_id=auth.uid() and nexus_private.access_level(workspace_id)>0)
with check(user_id=auth.uid() and nexus_private.access_level(workspace_id)>0);

-- Read the original sources with current row policies. No message bodies,
-- titles or participant names are copied into a second store.
create function public.notification_feed(w uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 with settings as (
 select coalesce(p.categories,array['Mention','Direct message','Reply','Announcement','Task assignment','Task due','Event reminder']) categories,
 p.quiet_start,p.quiet_end,p.snooze_until,p.seen_through from public.workspaces s
 left join public.inbox_preferences p on p.workspace_id=s.id and p.user_id=auth.uid() where s.id=w
 ), visible as (
 select c.id,c.announcements,c.direct_key is not null as direct from public.conversations c
 where c.workspace_id=w and not c.archived and (c.expires_at is null or c.expires_at>now())
 and not exists(select from public.room_preferences p where p.conversation_id=c.id and p.user_id=auth.uid() and p.muted)
 ), activity as (
 select case when exists(select from public.mentions t where t.message_id=m.id and t.recipient=auth.uid()) then 'Mention'
 when c.direct then 'Direct message'
 when c.announcements and m.parent_id is null then 'Announcement'
 when exists(select from public.messages root where root.id=m.parent_id and root.sender=auth.uid()) then 'Reply'
 else 'Channel activity' end category,
 'Messages' destination,c.id target,m.created_at happened,m.id::text source,m.parent_id thread
 from public.messages m join visible c on c.id=m.conversation_id
 where m.workspace_id=w and not m.removed and m.sender<>auth.uid() and m.created_at>=now()-interval '30 days'
 union all
 select a.category,case when i.kind='Tasks' then 'Tasks' else 'Calendar' end,i.id,a.happened,i.id::text,null
 from public.channel_items i cross join lateral (
 select 'Task assignment' category,i.created_at happened where i.kind='Tasks' and i.author<>auth.uid() and auth.uid()=any(i.assignees)
 union all
 select case when i.kind='Tasks' then 'Task due' else 'Event reminder' end,greatest(i.created_at,i.at_time-interval '24 hours')
 where i.at_time between now() and now()+interval '24 hours' and (i.kind='Events' or i.author=auth.uid() or auth.uid()=any(i.assignees))
 ) a
 where i.workspace_id=w and not i.done and (i.conversation_id is null or exists(select from visible v where v.id=i.conversation_id))
 and a.happened>=now()-interval '30 days'
 )
 select jsonb_build_object('settings',to_jsonb(s),'as_of',now(),'items',coalesce((select jsonb_agg(n) from (
 select a.*,coalesce(a.happened>s.seen_through,true) as fresh from activity a where a.category=any(s.categories)
 order by a.happened desc,a.source,a.category limit 50
 ) n),'[]')) from settings s
$$;
revoke all on function public.notification_feed from public,anon;
grant execute on function public.notification_feed to authenticated;
commit;
