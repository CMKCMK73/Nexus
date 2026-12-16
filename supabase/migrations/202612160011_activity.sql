begin;
create unlogged table nexus_private.pulses(
 room uuid references public.conversations on delete cascade,person uuid references auth.users on delete cascade,
 until_at timestamptz not null,typing_until timestamptz,primary key(room,person)
);
revoke all on nexus_private.pulses from public,anon,authenticated;
create function public.pulse(c uuid,signal text) returns table(person_id uuid,typing boolean)
language plpgsql security definer set search_path='' as $$
declare w uuid;
begin
 select workspace_id into w from public.conversations where id=c;
 if not found or not nexus_private.can_read(w,c) then raise insufficient_privilege;end if;
 if signal='away' then delete from nexus_private.pulses where room=c and person=auth.uid();
 elsif signal in ('active','typing','idle') then
 insert into nexus_private.pulses values(c,auth.uid(),now()+interval '25 seconds',
 case when signal='typing' and nexus_private.writable(w,c) then now()+interval '6 seconds' end)
 on conflict(room,person) do update set until_at=excluded.until_at,typing_until=case when signal='active' then pulses.typing_until else excluded.typing_until end;
 end if;
 return query select p.person,coalesce(p.typing_until>now(),false) from nexus_private.pulses p join public.memberships m on m.workspace_id=w and m.user_id=p.person
 where p.room=c and p.until_at>now() and m.status='active' and exists(select from public.conversations room where room.id=c and (not room.private or exists(select from public.participants part where part.conversation_id=c and part.user_id=p.person)));
end $$;
select cron.schedule('nexus-expire-presence','* * * * *','delete from nexus_private.pulses where until_at<now()');

create table public.mentions(
 message_id bigint references public.messages on delete cascade, recipient uuid references auth.users on delete cascade,
 primary key(message_id,recipient)
);
create index mention_inbox on public.mentions(recipient,message_id desc);
alter table public.mentions enable row level security;
revoke all on public.mentions from public,anon,authenticated;
grant select on public.mentions to authenticated;
create policy mention_me on public.mentions for select to authenticated using(recipient=auth.uid() and exists(select from public.messages where id=message_id));
create function nexus_private.mention() returns trigger language plpgsql security definer set search_path='' as $$
declare tag text[]; target uuid;  tokens int:=0;
begin
 delete from public.mentions where message_id=new.id;
 for tag in select regexp_matches(new.body,'@\[(user|role|channel):([0-9a-f-]+|all)\]','g') loop
 tokens:=tokens+1;
 if tokens>20 then raise exception 'Mention limit';end if;
 if tag[1]='channel' then
 if tag[2]<>'all' or not nexus_private.allowed(new.workspace_id,'broadcast') then raise insufficient_privilege;end if;
 else target:=tag[2]::uuid;end if;

 insert into public.mentions(message_id,recipient)
 select new.id,m.user_id from public.memberships m join public.conversations r on r.workspace_id=m.workspace_id and r.id=new.conversation_id
 where m.workspace_id=new.workspace_id and m.status='active'
 and (not r.private or exists(select from public.participants p where p.conversation_id=r.id and p.user_id=m.user_id))
 and (tag[1]='channel' or (tag[1]='user' and m.user_id=target) or
 (tag[1]='role' and exists(select from public.assignments a where a.workspace_id=m.workspace_id and a.user_id=m.user_id and a.role_id=target)))
 on conflict do nothing;
 if tag[1]='user' and not exists(select from public.mentions where message_id=new.id and recipient=target) then raise insufficient_privilege;end if;
 end loop;
 return new;
end $$;
create trigger index_mentions after insert or update of body on public.messages for each row execute function nexus_private.mention();
revoke all on function nexus_private.mention from public,anon,authenticated;
revoke all on function public.pulse from public,anon;
grant execute on function public.pulse to authenticated;
commit;
