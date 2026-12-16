begin;
create table nexus_private.acknowledgments(
 mid bigint references public.messages on delete cascade,
 revision int not null,
 reader uuid references auth.users on delete cascade,
 acknowledged_at timestamptz not null default clock_timestamp(),
 primary key(mid,revision,reader)
);
alter table nexus_private.acknowledgments enable row level security;
revoke all on nexus_private.acknowledgments from public,anon,authenticated;

-- A reader acknowledges only the displayed revision. Only the sender can
-- request other readers' receipts. No passive reads are recorded here.
create function public.announcement_receipts(post_id bigint,expected int,accept boolean)
returns table(person uuid,received timestamptz)
language plpgsql security definer set search_path='' as $$
declare sender_id uuid;
begin
 select m.sender into sender_id from public.messages m join public.conversations c on c.id=m.conversation_id
 where m.id=post_id and m.version=expected and m.parent_id is null and not m.removed and c.announcements
 and nexus_private.can_read(m.workspace_id,m.conversation_id)
 and (not accept or (not c.archived and (c.expires_at is null or c.expires_at>now())))
 for share of m,c;
 if not found then raise insufficient_privilege;end if;
 if accept then
 insert into nexus_private.acknowledgments(mid,revision,reader) values(post_id,expected,auth.uid()) on conflict do nothing;
 end if;
 return query select r.reader,r.acknowledged_at from nexus_private.acknowledgments r
 where r.mid=post_id and r.revision=expected and (sender_id=auth.uid() or r.reader=auth.uid()) order by r.acknowledged_at;
end $$;
revoke all on function public.announcement_receipts from public,anon;
grant execute on function public.announcement_receipts to authenticated;
commit;
