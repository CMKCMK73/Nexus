begin;
create table public.coaching_sessions(
 id uuid primary key default gen_random_uuid(),
 submission uuid not null references public.coaching_entries on delete cascade,
 proposed_by uuid not null references auth.users on delete cascade,
 starts_at timestamptz not null,
 minutes int not null check(minutes in (15,30,45,60)),
 status text not null default 'Proposed' check(status in ('Proposed','Confirmed','Cancelled'))
);
create unique index open_session on public.coaching_sessions(submission) where status<>'Cancelled';
alter table public.coaching_sessions enable row level security;
revoke all on public.coaching_sessions from public,anon,authenticated;
grant select on public.coaching_sessions to authenticated;
create policy pair_sessions on public.coaching_sessions for select to authenticated using(exists(select from public.coaching_entries e where e.id=submission));
alter table public.channel_items add column session_id uuid references public.coaching_sessions on delete cascade;
create unique index session_calendar on public.channel_items(session_id,author) where session_id is not null;
create function public.coaching_session(entry_id uuid,action text,session_key uuid,proposed timestamptz,duration int)
returns uuid language plpgsql security definer set search_path='' as $$
declare e public.coaching_entries; s public.coaching_sessions;
begin
 select * into e from public.coaching_entries where id=entry_id and kind='Submission' for update;
 if not found or auth.uid() is null or auth.uid() not in(e.learner,e.coach)
 or nexus_private.can_read(e.workspace_id,e.conversation_id) is not true or nexus_private.team_coach(e.workspace_id,e.conversation_id,e.coach) is not true
 or not exists(select from public.participants p join public.memberships m using(workspace_id,user_id) where p.conversation_id=e.conversation_id and p.user_id=e.learner and m.status='active' and m.adult_verified_at is not null)
 then raise insufficient_privilege;end if;
 if action='propose' then
 if nexus_private.writable(e.workspace_id,e.conversation_id) is not true or proposed<=now() or proposed>now()+interval '1 year' then raise insufficient_privilege;end if;
 insert into public.coaching_sessions(submission,proposed_by,starts_at,minutes) values(e.id,auth.uid(),proposed,duration) returning * into s;
 return s.id;
 end if;
 select * into s from public.coaching_sessions where id=session_key and submission=e.id and status<>'Cancelled' for update;
 if not found then raise insufficient_privilege;end if;
 if action='cancel' then
 update public.coaching_sessions set status='Cancelled' where id=s.id;
 delete from public.channel_items where session_id=s.id;
 elsif action='confirm' and s.status='Proposed' and s.proposed_by<>auth.uid() and s.starts_at>now() and nexus_private.writable(e.workspace_id,e.conversation_id) then
 perform 1 from public.memberships where workspace_id=e.workspace_id and user_id in(e.coach,e.learner) order by user_id for update;
 if exists(select from public.coaching_sessions t join public.coaching_entries a on a.id=t.submission
 where t.status='Confirmed' and a.workspace_id=e.workspace_id and (a.learner in(e.coach,e.learner) or a.coach in(e.coach,e.learner))
 and t.starts_at<s.starts_at+make_interval(mins=>s.minutes) and s.starts_at<t.starts_at+make_interval(mins=>t.minutes))
 then raise exception 'Session conflict';end if;
 update public.coaching_sessions set status='Confirmed' where id=s.id;
 insert into public.channel_items(workspace_id,author,kind,title,at_time,session_id)
 select e.workspace_id,person,'Events','Coaching session · '||s.minutes||' min',s.starts_at,s.id from unnest(array[e.learner,e.coach]) person;
 else raise insufficient_privilege;end if;
 return s.id;
end $$;
revoke all on function public.coaching_session from public,anon;
grant execute on function public.coaching_session to authenticated;
commit;
