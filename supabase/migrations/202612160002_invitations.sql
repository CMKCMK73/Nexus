begin;
-- Only operators can attest adulthood. Never infer it from signup metadata.
create table nexus_private.clearances (
 workspace_id uuid references public.workspaces, user_id uuid references auth.users,
 verified_at timestamptz not null default now(), primary key(workspace_id,user_id)
);
create table public.invitations (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null, recipient uuid not null, sender uuid not null,
 expires_at timestamptz not null default now()+interval '7 days',
 accepted_at timestamptz,
 foreign key(workspace_id,recipient) references nexus_private.clearances,
 foreign key(workspace_id,sender) references public.memberships
);
create index invitation_inbox on public.invitations(recipient,expires_at);
alter table public.invitations enable row level security;
revoke all on public.invitations from public,anon,authenticated;
grant select on public.invitations to authenticated;
create policy inspect_invites on public.invitations for select to authenticated
 using(recipient=auth.uid() or nexus_private.access_level(workspace_id)>=2);

create function public.invite(w uuid, address text) returns void
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 perform 1 from public.workspaces where id=w for update;
 if nexus_private.access_level(w)<2 then raise insufficient_privilege; end if;
 select u.id into target from auth.users u join nexus_private.clearances c on u.id=c.user_id
 where c.workspace_id=w and lower(u.email)=lower(trim(address)) and u.email_confirmed_at is not null;
 if target is null or exists(select from public.memberships where workspace_id=w and user_id=target)
 or exists(select from public.invitations where workspace_id=w and recipient=target and expires_at>now())
 then raise exception 'Account unavailable for invitation'; end if;
 insert into public.invitations(workspace_id,recipient,sender) values(w,target,auth.uid());
end $$;

create function public.inbox() returns table(invitation uuid,workspace text)
language sql stable security definer set search_path='' as $$
 select i.id,w.name from public.invitations i join public.workspaces w on i.workspace_id=w.id
 join public.memberships m on m.workspace_id=w.id and m.user_id=i.sender
 where recipient=auth.uid() and accepted_at is null and expires_at>now() and m.status='active'
 and exists(select from public.assignments a join public.roles r on a.workspace_id=r.workspace_id and a.role_id=r.id
 where a.workspace_id=w.id and a.user_id=i.sender and r.kind in ('owner','admin'))
$$;
create function public.join_workspace(ticket uuid, nickname text) returns void
language plpgsql security definer set search_path='' as $$
declare w uuid;
begin
 select workspace_id into w from public.invitations where id=ticket and recipient=auth.uid();
 perform 1 from public.workspaces where id=w for update;
 if not exists(select from public.inbox() where invitation=ticket) then raise insufficient_privilege; end if;
 insert into public.memberships(workspace_id,user_id,display_name,status,adult_verified_at)
 select w,auth.uid(),trim(nickname),'active',verified_at from nexus_private.clearances
 where workspace_id=w and user_id=auth.uid();
 insert into public.assignments select w,auth.uid(),id from public.roles where workspace_id=w and kind='guest';
 update public.invitations set accepted_at=now() where id=ticket;
end $$;

create table public.settings_audit (
 id bigint generated always as identity primary key,
 workspace_id uuid not null references public.workspaces,actor uuid not null, detail jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.settings_audit enable row level security;
revoke all on public.settings_audit from public,anon,authenticated;
grant select on public.settings_audit to authenticated;
create policy admin_history on public.settings_audit for select to authenticated using(nexus_private.access_level(workspace_id)>=2);
create index settings_history on public.settings_audit(workspace_id, created_at desc);
create index membership_history on public.membership_audit(workspace_id, created_at desc);
create function public.configure_workspace(w uuid, title text, color text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.workspaces where id=w for update;
 if nexus_private.access_level(w)<>3 then raise insufficient_privilege; end if;
 update public.workspaces set name=trim(title),accent=color where id=w;
 insert into public.settings_audit(workspace_id,actor,detail) values(w,auth.uid(),jsonb_build_object('name',trim(title),'accent',color));
end $$;
create function public.set_assignment(w uuid, subject uuid, label text, enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare rid uuid; rank int;
begin
 perform 1 from public.workspaces where id=w for update;
 rank:=nexus_private.access_level(w);
 if rank<2 or subject=auth.uid() or label='owner' or (label='admin' and rank<3)
 or not exists(select from public.memberships where workspace_id=w and user_id=subject and status='active')
 or exists(select from public.assignments a join public.roles r on a.workspace_id=r.workspace_id and a.role_id=r.id
 where a.workspace_id=w and user_id=subject and (kind='owner' or (kind='admin' and rank<3)))
 then raise insufficient_privilege; end if;
 select id into strict rid from public.roles where workspace_id=w and name=label and kind<>'owner' and (kind<>'admin' or rank=3);
 if enabled then insert into public.assignments values(w,subject,rid);
 else delete from public.assignments where workspace_id=w and user_id=subject and role_id=rid;
 if not found then raise insufficient_privilege; end if;
 end if;
 insert into public.settings_audit(workspace_id,actor,detail) values(w,auth.uid(),jsonb_build_object('role',label,'assigned',enabled,'subject',subject));
end $$;
revoke all on function public.invite,public.inbox,public.join_workspace,public.configure_workspace,public.set_assignment from public,anon;
grant execute on function public.invite,public.inbox,public.join_workspace,public.configure_workspace,public.set_assignment to authenticated;
commit;
