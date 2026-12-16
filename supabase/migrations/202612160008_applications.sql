begin;
create table public.applications(
 workspace_id uuid,applicant uuid,display_name text not null check(length(trim(display_name)) between 1 and 80),
 statement text not null check(length(trim(statement)) between 1 and 500),
 submitted timestamptz not null default now(),decision text check(decision in ('approve','decline')),
 reviewer uuid, reviewed timestamptz,
 primary key(workspace_id,applicant),
 foreign key(workspace_id,applicant) references nexus_private.clearances on delete cascade,
 foreign key(workspace_id,reviewer) references public.memberships
);
alter table public.applications enable row level security;
revoke all on public.applications from public,anon,authenticated;
grant select on public.applications to authenticated;
create policy review_queue on public.applications for select to authenticated using(applicant=auth.uid() or nexus_private.access_level(workspace_id)>=2);
create function public.eligibility() returns table(id uuid,title text,state text) language sql stable security definer set search_path='' as $$
 select w.id,w.name,case when a.submitted is null then 'available' else coalesce(a.decision,'pending') end
 from nexus_private.clearances c join public.workspaces w on c.workspace_id=w.id
 join auth.users u on u.id=c.user_id and u.email_confirmed_at is not null
 left join public.applications a on a.workspace_id=w.id and a.applicant=c.user_id
 where c.user_id=auth.uid() and not exists(select from public.memberships m where m.workspace_id=w.id and m.user_id=c.user_id)
 and not exists(select from public.inbox() i join public.invitations inv on inv.id=i.invitation where inv.workspace_id=w.id)
$$;
create function public.apply_membership(w uuid,nickname text,reason text) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.workspaces where id=w for update;
 if not exists(select from public.eligibility() where id=w and state='available') then raise insufficient_privilege; end if;
 insert into public.applications(workspace_id,applicant,display_name,statement) values(w,auth.uid(),trim(nickname),trim(reason));
end $$;
create function public.review_application(w uuid,person uuid,outcome text) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.workspaces where id=w for update;
 if nexus_private.access_level(w)<2 or person=auth.uid() or outcome is null or outcome not in ('approve','decline')
 or exists(select from public.memberships where workspace_id=w and user_id=person) then raise insufficient_privilege; end if;
 update public.applications set decision=outcome,reviewer=auth.uid(),reviewed=now() where workspace_id=w and applicant=person and decision is null;
 if not found then raise insufficient_privilege; end if;
 update public.invitations set expires_at=now() where workspace_id=w and recipient=person and accepted_at is null;
 if outcome='approve' then
 insert into public.memberships(workspace_id,user_id,display_name,status,adult_verified_at)
 select w,person,a.display_name,'active',c.verified_at from public.applications a join nexus_private.clearances c on c.workspace_id=w and c.user_id=person
 where a.workspace_id=w and a.applicant=person;
 insert into public.assignments select w,person,id from public.roles where workspace_id=w and kind='guest';
 end if;
 insert into public.settings_audit(workspace_id,actor,detail) values(w,auth.uid(),jsonb_build_object('application',person,'decision',outcome));
end $$;
revoke all on function public.eligibility,public.apply_membership,public.review_application from public,anon;
grant execute on function public.eligibility,public.apply_membership,public.review_application to authenticated;
commit;
