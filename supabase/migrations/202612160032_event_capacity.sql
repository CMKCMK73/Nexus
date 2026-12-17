begin;
alter table public.channel_items add column capacity integer
 check(capacity is null or (kind='Events' and conversation_id is not null and capacity between 1 and 500));
grant insert(capacity) on public.channel_items to authenticated;
create function nexus_private.check_signup() returns trigger
language plpgsql security definer set search_path='' as $$
declare seats integer;
begin
 select i.capacity into seats from public.channel_items i join public.conversations c on c.id=i.conversation_id
 where i.id=new.event_id and i.workspace_id=new.workspace_id and i.kind='Events' and new.person=auth.uid()
 and nexus_private.can_read(i.workspace_id,i.conversation_id) and not c.archived and (c.expires_at is null or c.expires_at>now())
 for update of i;
 if not found then raise insufficient_privilege; end if;
 if seats is not null and new.response='Going' and
 (select count(*) from public.event_responses r where r.event_id=new.event_id and r.person<>new.person and r.response='Going')>=seats then
 raise exception 'Sign-up full';
 end if;
 return new;
end $$;
revoke all on function nexus_private.check_signup from public,anon,authenticated;
create trigger check_signup before insert or update on public.event_responses for each row execute function nexus_private.check_signup();
commit;
