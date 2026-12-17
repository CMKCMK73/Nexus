begin;
create table nexus_private.reports(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces on delete cascade,
 reporter uuid not null references auth.users on delete cascade,
 post_id bigint not null references public.messages on delete cascade,
 revision int not null,
 reason text not null check(length(trim(reason)) between 1 and 1000),
 filed timestamptz not null default clock_timestamp(),
 outcome text check(outcome in ('Reviewed','Dismissed')),
 unique(reporter,post_id,revision)
);
create index report_queue on nexus_private.reports(workspace_id,filed) where outcome is null;
alter table nexus_private.reports enable row level security;
revoke all on nexus_private.reports from public,anon,authenticated,service_role;

create table nexus_private.report_audit(
 id bigint generated always as identity primary key,
 workspace_id uuid not null references public.workspaces on delete cascade,
 actor uuid not null, detail jsonb not null,created_at timestamptz not null default clock_timestamp()
);
alter table nexus_private.report_audit enable row level security;
revoke all on nexus_private.report_audit from public,anon,authenticated,service_role;
create index reviewed_cases on nexus_private.report_audit(workspace_id,actor,((detail->>'report')));
create function public.report_message(mid bigint,expected int,details text) returns void language plpgsql security definer set search_path='' as $$
declare m public.messages; rid uuid;
begin
 select * into m from public.messages where id=mid and version=expected and not removed and sender<>auth.uid() for share;
 if not found or nexus_private.can_read(m.workspace_id,m.conversation_id) is not true then raise insufficient_privilege;end if;
 perform 1 from public.memberships where workspace_id=m.workspace_id and user_id=auth.uid() for update;
 if (select count(*) from nexus_private.reports where workspace_id=m.workspace_id and reporter=auth.uid() and filed>now()-interval '10 minutes')>=10 then raise exception 'Report limit';end if;
 insert into nexus_private.reports(workspace_id,reporter,post_id,revision,reason) values(m.workspace_id,auth.uid(),mid,expected,trim(details))
 on conflict do nothing returning id into rid;
 if rid is not null then
 insert into nexus_private.report_audit(workspace_id,actor,detail) values(m.workspace_id,auth.uid(),jsonb_build_object('report',rid,'action','filed'));
 end if;
end $$;

create function public.report_queue(w uuid) returns table(case_id uuid,submitted timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if nexus_private.access_level(w)<2 then raise insufficient_privilege;end if;
 return query select r.id,r.filed from nexus_private.reports r join public.messages m on m.id=r.post_id
 where r.workspace_id=w and r.outcome is null and auth.uid() not in(r.reporter,m.sender) order by r.filed limit 100;
end $$;

create function public.review_report(case_id uuid,decision text) returns jsonb language plpgsql security definer set search_path='' as $$
declare r nexus_private.reports; m public.messages; excerpt text;
begin
 select * into r from nexus_private.reports where id=case_id and outcome is null for update;
 if not found or nexus_private.access_level(r.workspace_id)<2 or r.reporter=auth.uid() then raise insufficient_privilege;end if;
 select * into strict m from public.messages where id=r.post_id;
 if m.sender=auth.uid() then raise insufficient_privilege;end if;
 if decision is not null then
 if not exists(select from nexus_private.report_audit a where a.workspace_id=r.workspace_id and a.actor=auth.uid() and a.detail->>'report'=r.id::text and a.detail->>'action'='opened') then raise insufficient_privilege;end if;
 update nexus_private.reports set outcome=decision where id=r.id;
 end if;
 insert into nexus_private.report_audit(workspace_id,actor,detail) values(r.workspace_id,auth.uid(),jsonb_build_object('report',r.id,'action',coalesce(decision,'opened')));
 if decision is not null then return null;end if;
 if m.version=r.revision then excerpt:=m.body;
 else select v.prior into excerpt from public.revisions v where v.mid=m.id and v.version=r.revision;end if;
 return jsonb_build_object('reporter',r.reporter,'sender',m.sender,'reason',r.reason,'body',excerpt,'changed',m.version<>r.revision);
end $$;
revoke all on function public.report_message,public.report_queue,public.review_report from public,anon;
grant execute on function public.report_message,public.report_queue,public.review_report to authenticated;
commit;
