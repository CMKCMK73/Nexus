begin;
-- A per-account notification carries no workspace, channel or role data.
create table public.access_versions(
 account uuid primary key references auth.users on delete cascade,
 revision uuid not null default gen_random_uuid()
);
alter table public.access_versions enable row level security;
revoke all on public.access_versions from public,anon,authenticated;
grant select on public.access_versions to authenticated;
create policy own_version on public.access_versions for select to authenticated using(account=auth.uid());
create function nexus_private.notify_access() returns trigger language plpgsql security definer set search_path='' as $$
declare person uuid;
begin
 if tg_table_name='invitations' then person:=new.recipient;
 elsif tg_op='DELETE' then person:=old.user_id;
 else person:=new.user_id;
 end if;
 insert into public.access_versions(account) values(person) on conflict(account) do update set revision=gen_random_uuid();
 return null;
end $$;
revoke all on function nexus_private.notify_access from public,anon,authenticated;
create trigger membership_change after insert or update of status on public.memberships for each row execute function nexus_private.notify_access();
create trigger participant_change after insert or delete on public.participants for each row execute function nexus_private.notify_access();
create trigger role_change after insert or delete on public.assignments for each row execute function nexus_private.notify_access();
create trigger invitation_change after insert or update of expires_at on public.invitations for each row execute function nexus_private.notify_access();
alter publication supabase_realtime add table public.access_versions;
commit;
