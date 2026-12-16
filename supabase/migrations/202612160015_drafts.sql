begin;
create table public.drafts(
 workspace_id uuid not null, conversation_id uuid not null, author uuid not null, thread bigint not null default 0,
 token uuid not null, body text not null check(length(body)<=4000), modified timestamptz not null default now(),
 primary key(author,conversation_id,thread),
 foreign key(workspace_id,conversation_id) references public.conversations(workspace_id,id) on delete cascade,
 foreign key(workspace_id,author) references public.memberships on delete cascade
);
alter table public.drafts enable row level security;
revoke all on public.drafts from public,anon,authenticated;
grant select on public.drafts to authenticated;
create policy personal_draft on public.drafts for select to authenticated using(author=auth.uid() and nexus_private.can_read(workspace_id,conversation_id));
create function public.save_draft(w uuid,c uuid,root bigint,account uuid,previous uuid,request uuid,content text) returns boolean
language plpgsql security definer set search_path='' as $$
declare current_token uuid;
begin
 perform 1 from public.memberships where workspace_id=w and user_id=auth.uid() and status='active' for update;
 if account is distinct from auth.uid() or not found or not nexus_private.can_read(w,c) or (root is not null and not exists(select from public.messages where conversation_id=c and id=root and parent_id is null)) then raise insufficient_privilege;end if;
 select token into current_token from public.drafts where author=auth.uid() and conversation_id=c and thread=coalesce(root,0);
 if current_token=request then return true;end if;
 if current_token is distinct from previous then return false;end if;
 if content='' then
 delete from public.drafts where author=auth.uid() and conversation_id=c and thread=coalesce(root,0);
 else
 if exists(select from public.messages where conversation_id=c and sender=auth.uid() and request_id=request) or exists(select from public.outbox where id=request and sender=auth.uid()) then return false;end if;
 insert into public.drafts(workspace_id,conversation_id,author,thread,token,body)
 values(w,c,auth.uid(),coalesce(root,0),request,content)
 on conflict(author,conversation_id,thread) do update set body=excluded.body,token=excluded.token,modified=now();
 end if;
 return true;
end $$;
revoke all on function public.save_draft from public,anon;
grant execute on function public.save_draft to authenticated;
-- Sending and scheduling retire only the exact revision that was accepted.
create function nexus_private.retire_draft() returns trigger language plpgsql security definer set search_path='' as $$
declare accepted uuid;
begin
 if tg_table_name='messages' then accepted:=new.request_id;else accepted:=new.id;end if;
 delete from public.drafts where author=new.sender and conversation_id=new.conversation_id and thread=coalesce(new.parent_id,0) and token=accepted;
 return new;
end $$;
revoke all on function nexus_private.retire_draft from public,anon,authenticated;
create trigger sent_draft after insert on public.messages for each row execute function nexus_private.retire_draft();
create trigger queued_draft after insert on public.outbox for each row execute function nexus_private.retire_draft();
commit;
