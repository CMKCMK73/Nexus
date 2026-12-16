begin;
create table public.polls(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null,
 conversation_id uuid not null,
 author uuid not null,
 question text not null check(length(trim(question)) between 1 and 300),
 choices text[] not null,
 anonymous boolean not null,
 multiple boolean not null,
 closes_at timestamptz not null,
 closed boolean not null default false,
 created_at timestamptz not null default now(),
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id) on delete cascade,
 foreign key(workspace_id,author) references public.memberships on delete cascade
);
create index polls_recent on public.polls(workspace_id,created_at desc);
alter table public.polls enable row level security;
revoke all on public.polls from public,anon,authenticated;
grant select on public.polls to authenticated;
create policy polls_visible on public.polls for select to authenticated using(nexus_private.can_read(workspace_id,conversation_id));

-- Anonymous choices are counted in place. A receipt prevents a second
-- submission without recording an individual's choices or a vote timestamp.
create table nexus_private.poll_receipts(
 poll_id uuid references public.polls on delete cascade,
 person uuid references auth.users on delete cascade,
 named_choices int[],
 primary key(poll_id,person)
);
create table nexus_private.poll_totals(
 poll_id uuid references public.polls on delete cascade,
 option_number int not null,
 votes int not null default 0,
 primary key(poll_id,option_number)
);
alter table nexus_private.poll_receipts enable row level security;
alter table nexus_private.poll_totals enable row level security;
revoke all on nexus_private.poll_receipts,nexus_private.poll_totals from public,anon,authenticated;

create function public.make_poll(w uuid,c uuid,subject text,options text[],hidden boolean,multi boolean,deadline timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare pid uuid;
begin
 if nexus_private.writable(w,c) is not true then raise insufficient_privilege;end if;
 if deadline is null or deadline<=clock_timestamp() or coalesce(cardinality(options),0) not between 2 and 12
 or exists(select from unnest(options) v where v is null or length(trim(v)) not between 1 and 120)
 or (select count(distinct lower(trim(v))) from unnest(options) v)<>cardinality(options)
 then raise exception 'Invalid deadline or options';end if;
 insert into public.polls(workspace_id,conversation_id,author,question,choices,anonymous,multiple,closes_at)
 values(w,c,auth.uid(),trim(subject),array(select trim(v) from unnest(options) v),hidden,multi,deadline)
 returning id into pid;
 insert into nexus_private.poll_totals(poll_id,option_number) select pid,n from generate_series(1,cardinality(options)) n;
 return pid;
end $$;

create function public.cast_vote(pid uuid,answers int[]) returns void
language plpgsql security definer set search_path='' as $$
declare p public.polls;
begin
 select * into p from public.polls where id=pid for update;
 if not found or nexus_private.can_read(p.workspace_id,p.conversation_id) is not true
 or p.closed or clock_timestamp()>=p.closes_at or exists(select from public.conversations where id=p.conversation_id and (archived or expires_at<=now()))
 then raise insufficient_privilege;end if;
 if coalesce(cardinality(answers),0)<1 or (not p.multiple and cardinality(answers)<>1)
 or cardinality(answers)>cardinality(p.choices)
 or (select count(distinct a) from unnest(answers) a where a between 1 and cardinality(p.choices))<>cardinality(answers)
 then raise exception 'Invalid selection';end if;
 insert into nexus_private.poll_receipts values(pid,auth.uid(),case when not p.anonymous then answers end);
 update nexus_private.poll_totals set votes=votes+1 where poll_id=pid and option_number=any(answers);
end $$;

create function public.close_poll(pid uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 update public.polls set closed=true where id=pid and nexus_private.can_read(workspace_id,conversation_id)
 and (author=auth.uid() or nexus_private.access_level(workspace_id)>=2);
 if not found then raise insufficient_privilege;end if;
end $$;
create function public.poll_status(pid uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare p public.polls; finished boolean; voted boolean;
begin
 select * into p from public.polls where id=pid;
 if not found or nexus_private.can_read(p.workspace_id,p.conversation_id) is not true then raise insufficient_privilege;end if;
 finished:=p.closed or p.closes_at<=now();
 voted:=exists(select from nexus_private.poll_receipts where poll_id=pid and person=auth.uid());
 return jsonb_build_object('closed',finished,'voted',voted,
 'totals',case when finished or (not p.anonymous and voted) then
 (select jsonb_agg(votes order by option_number) from nexus_private.poll_totals where poll_id=pid) end,
 'named',case when not p.anonymous and (finished or voted) then
 (select jsonb_agg(jsonb_build_object('person',person,'answers',named_choices)) from nexus_private.poll_receipts where poll_id=pid) end);
end $$;
revoke all on function public.make_poll,public.cast_vote,public.close_poll,public.poll_status from public,anon;
grant execute on function public.make_poll,public.cast_vote,public.close_poll,public.poll_status to authenticated;
commit;
