begin;
-- Null conversation means a private item. Workspace administrators get no
-- implicit access. The author must still be active in this workspace.
alter table public.channel_items alter column conversation_id drop not null;
alter table public.channel_items add constraint item_identity unique(workspace_id,id);
alter table public.channel_items add constraint private_item_members check(conversation_id is not null or cardinality(assignees)=0);
create policy personal_items on public.channel_items for select to authenticated using (
 conversation_id is null and author=auth.uid() and nexus_private.access_level(workspace_id)>0);
create policy personal_creation on public.channel_items for insert to authenticated with check (
 conversation_id is null and author=auth.uid() and nexus_private.access_level(workspace_id)>0);
create policy personal_completion on public.channel_items for update to authenticated using (
 kind='Tasks' and conversation_id is null and author=auth.uid() and nexus_private.access_level(workspace_id)>0);

create table public.event_responses(
 workspace_id uuid not null, event_id uuid not null, person uuid not null,
 response text not null check(response in ('Going','Maybe','Declined')),
 primary key(event_id,person),
 foreign key(workspace_id,event_id) references public.channel_items(workspace_id,id) on delete cascade,
 foreign key(workspace_id,person) references public.memberships on delete cascade
);
create index event_responses_member on public.event_responses(workspace_id,person);
alter table public.event_responses enable row level security;
revoke all on public.event_responses from public,anon,authenticated;
grant select,insert(workspace_id,event_id,person,response),update(response) on public.event_responses to authenticated;
create function nexus_private.shared_event(e uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select from public.channel_items i where i.id=e and i.kind='Events' and i.conversation_id is not null)
$$;
revoke all on function nexus_private.shared_event from public,anon;
grant execute on function nexus_private.shared_event to authenticated;
create policy audience on public.event_responses for select to authenticated using(nexus_private.shared_event(event_id));
create policy rsvp on public.event_responses for insert to authenticated with check(person=auth.uid() and nexus_private.shared_event(event_id));
create policy change_rsvp on public.event_responses for update to authenticated using(person=auth.uid() and nexus_private.shared_event(event_id));
alter publication supabase_realtime add table public.event_responses;
commit;
