begin;
create table nexus_private.drive_grants (
  workspace_id uuid not null,
  user_id uuid not null,
  connection_id uuid not null unique,
  envelope text not null check(length(envelope) between 48 and 32768),
  primary key(workspace_id,user_id),
  foreign key(workspace_id,user_id) references public.memberships on delete cascade
);
alter table nexus_private.drive_grants enable row level security;
revoke all on nexus_private.drive_grants from public,anon,authenticated,service_role;

create function public.read_drive_grant(w uuid, account uuid)
returns table(connection_id uuid,envelope text)
language sql stable security definer set search_path='' as $$
  select d.connection_id,d.envelope from nexus_private.drive_grants d
  join public.memberships m using(workspace_id,user_id)
  where d.workspace_id=w and d.user_id=account and m.status='active'
$$;

-- A new consent gets a new connection. Old requests cannot overwrite a
-- replacement connection or recreate a grant after disconnect.
create function public.write_drive_grant(w uuid, account uuid, connection uuid, sealed text, previous uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform from public.memberships where workspace_id=w and user_id=account and status='active' for update;
  if not found then return false; end if;
  if previous is null then
    insert into nexus_private.drive_grants values(w,account,connection,sealed) on conflict do nothing;
  else
    update nexus_private.drive_grants set connection_id=connection,envelope=sealed
    where workspace_id=w and user_id=account and connection_id=previous;
  end if;
  return found;
end $$;

create function public.remove_drive_grant(w uuid, account uuid, connection uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  delete from nexus_private.drive_grants where workspace_id=w and user_id=account and connection_id=connection;
  return found;
end $$;

create function nexus_private.forget_drive_grant() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from nexus_private.drive_grants where workspace_id=new.workspace_id and user_id=new.user_id;
  return null;
end $$;
create trigger forget_drive_grant after update of status on public.memberships
  for each row when (new.status='revoked') execute function nexus_private.forget_drive_grant();
revoke all on function nexus_private.forget_drive_grant, public.read_drive_grant, public.write_drive_grant, public.remove_drive_grant from public,anon,authenticated;
grant execute on function public.read_drive_grant, public.write_drive_grant, public.remove_drive_grant to service_role;
commit;
