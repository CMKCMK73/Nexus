begin;
alter table public.channel_items add column discussion_id bigint references public.messages on delete set null;
grant insert(discussion_id) on public.channel_items to authenticated;

create function nexus_private.validate_discussion() returns trigger language plpgsql
security invoker set search_path='' as $$
begin
 if new.discussion_id is not null and not exists(
 select from public.messages m where m.id=new.discussion_id and m.conversation_id=new.conversation_id
 and m.workspace_id=new.workspace_id and m.parent_id is null and not m.removed)
 then raise insufficient_privilege; end if;
 return new;
end $$;
revoke all on function nexus_private.validate_discussion from public,anon,authenticated;
create trigger validate_discussion before insert or update of discussion_id on public.channel_items
 for each row execute function nexus_private.validate_discussion();

-- Use the same thread, author, rate limit and delivery rules as channel posts.
create function public.start_item_discussion(item_id uuid,initial_comment text) returns bigint
language plpgsql security definer set search_path='' as $$
declare i public.channel_items; root bigint;
begin
 select * into i from public.channel_items where id=item_id and conversation_id is not null for update;
 if not found or nexus_private.writable(i.workspace_id,i.conversation_id) is not true then raise insufficient_privilege;end if;
 if i.discussion_id is not null then raise exception 'Discussion already started';end if;
 if nullif(trim(initial_comment),'') is null or length(initial_comment)>3500 then raise exception 'Invalid comment';end if;
 root:=public.send_to_channel(i.workspace_id,i.conversation_id,gen_random_uuid(),
 (case when i.kind='Tasks' then 'Task · ' else 'Event · ' end)||replace(i.title,'@[','@ [')||E'\n\n'||trim(initial_comment),null);
 update public.channel_items set discussion_id=root where id=i.id;
 return root;
end $$;
revoke all on function public.start_item_discussion from public,anon;
grant execute on function public.start_item_discussion to authenticated;
commit;
