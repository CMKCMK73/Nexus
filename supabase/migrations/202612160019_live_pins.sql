begin;
create or replace function public.mark_message(mid bigint,category text,enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare w uuid; c uuid;
begin
 select workspace_id,conversation_id into w,c from public.messages where id=mid and not removed;
 if not found or not nexus_private.can_read(w,c) or category not in ('saved','pin') or category is null or enabled is null
 or (category='pin' and not nexus_private.allowed(w,'pins')) then raise insufficient_privilege; end if;
 if enabled then insert into public.message_marks(message_id,user_id,kind) values(mid,auth.uid(),category) on conflict do nothing;
 else delete from public.message_marks where message_id=mid and kind=category and (category='pin' or user_id=auth.uid()); end if;
 if category='pin' then
 update public.messages set reaction_version=reaction_version+1 where id=mid;
 insert into public.settings_audit(workspace_id,actor,detail) values(w,auth.uid(),jsonb_build_object('message',mid,'pinned',enabled));
 end if;
end $$;
commit;
