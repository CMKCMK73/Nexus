begin;
create table public.chat_cards(
 post_id bigint primary key references public.messages on delete cascade,
 poll_id uuid references public.polls on delete cascade,
 event_id uuid references public.channel_items on delete cascade,
 check(num_nonnulls(poll_id,event_id)=1)
);
alter table public.chat_cards enable row level security;
revoke all on public.chat_cards from public,anon,authenticated;
grant select on public.chat_cards to authenticated;
create policy readable_post on public.chat_cards for select to authenticated using(
 exists(select from public.messages where id=post_id and not removed));

create function public.post_card(w uuid,c uuid,kind text,target uuid,token uuid)
returns bigint language plpgsql security definer set search_path='' as $$
declare mid bigint; pid uuid; eid uuid;
begin
 if nexus_private.writable(w,c) is not true or token is null then raise insufficient_privilege; end if;
 if kind='poll' then
 select id into pid from public.polls where id=target and workspace_id=w and conversation_id=c;
 elsif kind='event' then
 select i.id into eid from public.channel_items i where i.id=target and i.workspace_id=w and i.conversation_id=c and i.kind='Events';
 end if;
 if pid is null and eid is null then raise insufficient_privilege;end if;
 perform 1 from public.memberships where workspace_id=w and user_id=auth.uid() for update;
 select id into mid from public.messages where conversation_id=c and sender=auth.uid() and request_id=token;
 if found then
 if not exists(select from public.chat_cards where post_id=mid and poll_id is not distinct from pid and event_id is not distinct from eid) then raise insufficient_privilege; end if;
 return mid;
 end if;
 mid:=public.post_message(w,c,token,case when pid is null then 'Shared an event' else 'Shared a poll' end);
 insert into public.chat_cards values(mid,pid,eid);
 return mid;
end $$;

create function public.feed_with_cards(c uuid,term text,category text,older bigint,root bigint)
returns setof jsonb language sql stable security invoker set search_path='' as $$
 select to_jsonb(f)||jsonb_build_object('poll',case when p.id is not null then to_jsonb(p) end,
 'event',case when i.id is not null then jsonb_build_object('id',i.id,'title',i.title,'at_time',i.at_time,'capacity',i.capacity) end)
 from public.feed(c,term,category,older,root) f
 left join public.chat_cards a on a.post_id=f.id and not f.removed
 left join public.polls p on p.id=a.poll_id and p.conversation_id=c
 left join public.channel_items i on i.id=a.event_id and i.conversation_id=c and i.kind='Events'
 order by f.id desc
$$;
revoke all on function public.post_card,public.feed_with_cards from public,anon;
grant execute on function public.post_card,public.feed_with_cards to authenticated;
commit;
