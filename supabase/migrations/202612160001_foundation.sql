begin;
create schema nexus_private;
revoke all on schema nexus_private from public;
grant usage on schema nexus_private to authenticated;

create table public.workspaces (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 90),
 accent text not null default 'indigo' check(accent in ('indigo','teal','berry')),
 created_at timestamptz not null default now()
);
create table public.memberships (
 workspace_id uuid references public.workspaces not null,
 user_id uuid references auth.users not null,
 display_name text not null check(length(trim(display_name)) between 1 and 80),
 bio text not null default '' check(length(bio)<=400),
 status text not null default 'pending' check(status in ('active','pending','suspended','revoked')),
 adult_verified_at timestamptz,
 created_at timestamptz not null default now(),
 primary key(workspace_id,user_id),
 check(status <> 'active' or adult_verified_at is not null)
);
create index memberships_by_user on public.memberships(user_id,status);
create table public.roles (
 workspace_id uuid references public.workspaces not null,
 id uuid default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 50),
 kind text not null default 'custom' check(kind in ('owner','admin','board','coach','parent','student','guest','custom')),
 primary key(workspace_id,id), unique(workspace_id,name)
);
create table public.assignments (
 workspace_id uuid, user_id uuid, role_id uuid,
 primary key(workspace_id,user_id,role_id),
 foreign key(workspace_id,user_id) references public.memberships,
 foreign key(workspace_id,role_id) references public.roles
);
create table public.membership_audit (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
 actor uuid not null, subject uuid not null, previous text not null, current_status text not null,
 created_at timestamptz not null default now(),
 foreign key(workspace_id,actor) references public.memberships,
 foreign key(workspace_id,subject) references public.memberships
);
create function nexus_private.seed_roles() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.roles(workspace_id,name,kind)
 select new.id,initcap(k),k from unnest(array['owner','admin','board','coach','parent','student','guest']) k;
 return new;
end $$;
create trigger workspace_roles after insert on public.workspaces for each row execute function nexus_private.seed_roles();

create function nexus_private.access_level(w uuid) returns int language sql stable security definer set search_path='' as $$
 select coalesce(max(case r.kind when 'owner' then 3 when 'admin' then 2 else 1 end),0)
 from public.memberships m left join public.assignments a using(workspace_id,user_id)
 left join public.roles r on r.workspace_id=m.workspace_id and r.id=a.role_id
 where m.workspace_id=w and m.user_id=auth.uid() and m.status='active'
$$;
alter table public.workspaces enable row level security;
alter table public.memberships enable row level security;
alter table public.roles enable row level security;
alter table public.assignments enable row level security;
alter table public.membership_audit enable row level security;
revoke all on public.workspaces,public.memberships,public.roles,public.assignments,public.membership_audit from public,anon,authenticated;
grant select on public.workspaces,public.roles,public.assignments,public.membership_audit to authenticated;
grant select(workspace_id,user_id,display_name,bio,status) on public.memberships to authenticated;
grant update(display_name,bio) on public.memberships to authenticated;
create policy workspace_read on public.workspaces for select to authenticated using(nexus_private.access_level(id)>0);
create policy directory on public.memberships for select to authenticated using(
 nexus_private.access_level(workspace_id)>=case when status='active' then 1 else 2 end);
create policy profile_edit on public.memberships for update to authenticated
 using(user_id=auth.uid() and status='active') with check(user_id=auth.uid() and status='active');
create policy roles_read on public.roles for select to authenticated using(nexus_private.access_level(workspace_id)>0);
create policy assignments_read on public.assignments for select to authenticated using(
 exists(select 1 from public.memberships m where m.workspace_id=assignments.workspace_id and m.user_id=assignments.user_id));
create policy audit_read on public.membership_audit for select to authenticated using(nexus_private.access_level(workspace_id)>=2);

create function public.change_member(w uuid, subject_id uuid, desired text) returns void
language plpgsql security definer set search_path='' as $$
declare power int; target int; prior text;
begin
 perform 1 from public.workspaces where id=w for update;
 power:=nexus_private.access_level(w);
 if power<2 or subject_id=auth.uid() then raise insufficient_privilege; end if;
 select status into prior from public.memberships where workspace_id=w and user_id=subject_id for update;
 select coalesce(max(case r.kind when 'owner' then 3 when 'admin' then 2 else 1 end),1)
 into target from public.assignments a join public.roles r on a.workspace_id=r.workspace_id and a.role_id=r.id
 where a.workspace_id=w and a.user_id=subject_id;
 if target>=power or prior is null or desired is null or not (
 (prior='active' and desired in ('suspended','revoked')) or
 (prior='suspended' and desired in ('active','revoked'))
 ) then raise insufficient_privilege; end if;
 update public.memberships set status=desired where workspace_id=w and user_id=subject_id;
 insert into public.membership_audit(workspace_id,actor,subject,previous,current_status)
 values(w,auth.uid(),subject_id,prior,desired);
end $$;
revoke all on function public.change_member(uuid,uuid,text) from public,anon;
grant execute on function public.change_member(uuid,uuid,text) to authenticated;
revoke all on all functions in schema nexus_private from public,anon;
grant execute on function nexus_private.access_level(uuid) to authenticated;
commit;
