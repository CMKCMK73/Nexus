begin;
create table nexus_private.drive_challenges (
 workspace_id uuid, user_id uuid, digest text not null check(length(digest)=64),
 issued timestamptz not null default now(), consumed boolean not null default false,
 primary key(workspace_id,user_id),
 foreign key(workspace_id,user_id) references public.memberships on delete cascade
);
alter table nexus_private.drive_challenges enable row level security;
revoke all on nexus_private.drive_challenges from public,anon,authenticated,service_role;

create function public.drive_challenge(w uuid, account uuid, fingerprint text, consume boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform from public.memberships where workspace_id=w and user_id=account and status='active' for update;
 if not found or consume is null then return false; end if;
 if consume then
  update nexus_private.drive_challenges set consumed=true where workspace_id=w and user_id=account
   and not consumed and digest=fingerprint and issued>now()-interval '10 minutes';
 else
  insert into nexus_private.drive_challenges(workspace_id,user_id,digest) values(w,account,fingerprint)
  on conflict(workspace_id,user_id) do update set digest=excluded.digest,issued=now(),consumed=false
  where nexus_private.drive_challenges.issued<now()-interval '10 seconds';
 end if;
 return found;
end $$;

create function nexus_private.cancel_drive_consent() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from nexus_private.drive_challenges where workspace_id=old.workspace_id and user_id=old.user_id;
 return null;
end $$;
create trigger cancel_pending_consent after update of status on public.memberships for each row when(new.status<>'active') execute function nexus_private.cancel_drive_consent();
create trigger cancel_on_disconnect after delete on nexus_private.drive_grants for each row execute function nexus_private.cancel_drive_consent();
revoke all on function public.drive_challenge,nexus_private.cancel_drive_consent from public,anon,authenticated;
grant execute on function public.drive_challenge to service_role;
commit;
