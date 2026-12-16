begin;
create table public.channel_forms(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null,
 conversation_id uuid not null,
 author uuid not null default auth.uid(),
 title text not null check(length(trim(title)) between 1 and 180),
 kind text not null check(kind in ('Feedback','Application','Sign-up','Questionnaire')),
 questions text[] not null,
 capacity int not null check(capacity between 1 and 1000),
 closes_at timestamptz not null,
 closed boolean not null default false,
 created_at timestamptz not null default now(),
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id) on delete cascade,
 foreign key(workspace_id,author) references public.memberships on delete cascade
);
create index forms_recent on public.channel_forms(workspace_id,created_at desc);
alter table public.channel_forms enable row level security;
revoke all on public.channel_forms from public,anon,authenticated;
grant select on public.channel_forms to authenticated;
create policy forms_visible on public.channel_forms for select to authenticated using(nexus_private.can_read(workspace_id,conversation_id));
create table public.form_answers(
 form_id uuid references public.channel_forms on delete cascade,
 respondent uuid references auth.users on delete cascade,
 answers text[] not null,
 submitted_at timestamptz not null default clock_timestamp(),
 primary key(form_id,respondent)
);
alter table public.form_answers enable row level security;
revoke all on public.form_answers from public,anon,authenticated;
grant select on public.form_answers to authenticated;
create policy limited_answers on public.form_answers for select to authenticated using(exists(
 select from public.channel_forms f where f.id=form_id and (f.author=auth.uid() or respondent=auth.uid())
));

create function public.create_channel_form(w uuid,c uuid,subject text,purpose text,prompts text[],slots int,deadline timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare fid uuid;
begin
 if nexus_private.writable(w,c) is not true then raise insufficient_privilege; end if;
 if deadline is null or deadline<=clock_timestamp() or coalesce(cardinality(prompts),0) not between 1 and 10
 or exists(select from unnest(prompts) q where q is null or length(trim(q)) not between 1 and 200)
 or (select count(distinct lower(trim(q))) from unnest(prompts) q)<>cardinality(prompts)
 then raise exception 'Invalid questions or deadline'; end if;
 insert into public.channel_forms(workspace_id,conversation_id,title,kind,questions,capacity,closes_at)
 values(w,c,trim(subject),purpose,array(select trim(q) from unnest(prompts) q),slots,deadline) returning id into fid;
 return fid;
end $$;

create function public.submit_channel_form(fid uuid,entries text[]) returns void
language plpgsql security definer set search_path='' as $$
declare f public.channel_forms;
begin
 select * into f from public.channel_forms where id=fid for update;
 if not found or nexus_private.can_read(f.workspace_id,f.conversation_id) is not true
 or f.closed or clock_timestamp()>=f.closes_at or exists(select from public.conversations where id=f.conversation_id and (archived or expires_at<=now()))
 or (select count(*) from public.form_answers where form_id=fid)>=f.capacity then raise insufficient_privilege; end if;
 if coalesce(cardinality(entries),0)<>cardinality(f.questions)
 or exists(select from unnest(entries) v where v is null or length(trim(v)) not between 1 and 2000)
 then raise exception 'Answer every question'; end if;
 insert into public.form_answers(form_id,respondent,answers) values(fid,auth.uid(),array(select trim(v) from unnest(entries) v));
end $$;

create function public.close_channel_form(fid uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 update public.channel_forms set closed=true where id=fid and nexus_private.can_read(workspace_id,conversation_id) and author=auth.uid();
 if not found then raise insufficient_privilege;end if;
end $$;
create function public.form_open(fid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.channel_forms f join public.conversations c on f.conversation_id=c.id where f.id=fid and nexus_private.can_read(f.workspace_id,f.conversation_id)
 and not f.closed and f.closes_at>now() and not c.archived and (c.expires_at is null or c.expires_at>now()) and (select count(*) from public.form_answers where form_id=fid)<f.capacity)
$$;
revoke all on function public.create_channel_form,public.submit_channel_form,public.close_channel_form,public.form_open from public,anon;
grant execute on function public.create_channel_form,public.submit_channel_form,public.close_channel_form,public.form_open to authenticated;
commit;
