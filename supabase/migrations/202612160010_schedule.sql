begin;
create extension if not exists pg_cron;
create table public.outbox(
 id uuid primary key,workspace_id uuid not null,conversation_id uuid not null,sender uuid not null,
 body text not null check(length(trim(body)) between 1 and 4000), parent_id bigint,
 due timestamptz not null,state text not null default 'pending' check(state in ('pending','blocked','failed')),
 attempts int not null default 0,
 foreign key(workspace_id,sender) references public.memberships on delete cascade,
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id) on delete cascade,
 foreign key(conversation_id,parent_id) references public.messages(conversation_id,id) on delete cascade
);
create index on public.outbox(due) where state='pending';
create index on public.outbox(sender,conversation_id);
alter table public.outbox enable row level security;
revoke all on public.outbox from public,anon,authenticated;
grant select,delete on public.outbox to authenticated;
create policy my_jobs on public.outbox for all to authenticated using(sender=auth.uid() and nexus_private.can_read(workspace_id,conversation_id));
create function public.schedule_post(w uuid,c uuid,token uuid,content text,root bigint,delivery timestamptz) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.memberships where workspace_id=w and user_id=auth.uid() and status='active' for update;
 if not found or not nexus_private.writable(w,c) or delivery<=now() or delivery>now()+interval '1 year' or
 (root is not null and not exists(select from public.messages where id=root and conversation_id=c and parent_id is null and not removed))
 or (select count(*) from public.outbox where sender=auth.uid())>=100 then raise insufficient_privilege; end if;
 insert into public.outbox(id,workspace_id,conversation_id,sender,body,parent_id,due)
 values(token,w,c,auth.uid(),content,root,delivery) on conflict do nothing;
 if not exists(select from public.outbox where id=token and sender=auth.uid() and body=content and conversation_id=c and due=delivery and parent_id is not distinct from root) then raise insufficient_privilege;end if;
end $$;
create function nexus_private.deliver() returns void language plpgsql security invoker set search_path='' as $$
declare job public.outbox;
begin
 for job in select * from public.outbox where state='pending' and due<=now() order by due limit 100 for update skip locked loop
 begin
 perform set_config('request.jwt.claim.sub',job.sender::text,true);
 if not nexus_private.writable(job.workspace_id,job.conversation_id) or (job.parent_id is not null and exists(select from public.messages where id=job.parent_id and removed)) then raise insufficient_privilege;end if;
 perform public.send_to_channel(job.workspace_id,job.conversation_id,job.id,job.body,job.parent_id);
 delete from public.outbox where id=job.id;
 exception when insufficient_privilege then update public.outbox set state='blocked' where id=job.id;
 when others then update public.outbox set attempts=attempts+1,state=case when attempts>=3 then 'failed' else 'pending' end,due=now()+interval '1 minute'*(attempts+1) where id=job.id;
 end;
 end loop;
 perform set_config('request.jwt.claim.sub','',true);
end $$;
revoke all on function public.schedule_post,nexus_private.deliver from public,anon,authenticated;
grant execute on function public.schedule_post to authenticated;
select cron.schedule('nexus-scheduled-sends','* * * * *','select nexus_private.deliver()');
commit;
