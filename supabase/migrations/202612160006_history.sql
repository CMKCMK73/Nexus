begin;
create table public.thread_reads(
 root bigint references public.messages on delete cascade,
 reader uuid references auth.users, last_seen bigint not null references public.messages on delete cascade,
 primary key(root,reader)
);
create index on public.thread_reads(reader);
alter table public.thread_reads enable row level security;
revoke all on public.thread_reads from public,anon,authenticated;
grant select on public.thread_reads to authenticated;
create policy own_thread on public.thread_reads for select to authenticated using(reader=auth.uid() and exists(select from public.messages where id=root));
create function public.read_thread(parent bigint, seen bigint) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.messages m where m.id=seen and m.parent_id=parent
 and nexus_private.can_read(m.workspace_id,m.conversation_id)) then raise insufficient_privilege; end if;
 insert into public.thread_reads values(parent,auth.uid(),seen)
 on conflict(root,reader) do update set last_seen=greatest(public.thread_reads.last_seen,excluded.last_seen);
end $$;

alter table public.messages add column edited_at timestamptz, add column removed boolean not null default false, add column version int not null default 1;
create table public.revisions(
 mid bigint references public.messages on delete cascade, version int, prior text not null, changed_at timestamptz not null default now(), primary key(mid,version)
);
alter table public.revisions enable row level security;
revoke all on public.revisions from public,anon,authenticated;
grant select on public.revisions to authenticated;
create policy author_history on public.revisions for select to authenticated using(exists(select from public.messages where id=mid and sender=auth.uid() and not removed));
create function public.revise(mid bigint,expected int,replacement text) returns void
language plpgsql security definer set search_path='' as $$
declare item public.messages;
begin
 select * into item from public.messages where id=mid and sender=auth.uid() and not removed for update;
 if not found or not nexus_private.can_read(item.workspace_id,item.conversation_id) then raise insufficient_privilege; end if;
 if item.version is distinct from expected then raise exception 'Stale message'; end if;
 if replacement is not null and trim(replacement)='' then raise exception 'Empty message'; end if;
 insert into public.revisions(mid,version,prior) values(mid,expected,item.body);
 update public.messages set version=version+1,edited_at=now(),removed=replacement is null,body=coalesce(trim(replacement),'[deleted]') where id=mid;
 if replacement is null then
 delete from public.message_marks where message_id=mid;
 delete from public.reactions where message_id=mid;
 end if;
end $$;
create function public.feed(c uuid,term text,category text,older bigint,root bigint)
returns table(id bigint,sender uuid,body text,created_at timestamptz,saved boolean,pinned boolean,parent_id bigint,replies bigint,reactions jsonb,unread bigint,version int,edited_at timestamptz,removed boolean)
language sql stable security invoker set search_path='' as $$
 select t.*,(select count(*) from public.messages r where r.parent_id=t.id and not r.removed and r.sender<>auth.uid() and r.id>coalesce(tr.last_seen,0)),
 m.version,m.edited_at,m.removed
 from public.timeline(c,term,category,older,root) t join public.messages m on m.id=t.id
 left join public.thread_reads tr on tr.root=t.id and tr.reader=auth.uid()
 order by t.id desc
$$;
revoke all on function public.read_thread,public.revise,public.feed from public,anon;
grant execute on function public.read_thread,public.revise,public.feed to authenticated;
commit;
