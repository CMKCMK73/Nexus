begin;
alter table public.channel_items add column drive_url text,
 add column priority text not null default 'Normal' check(priority in ('Low','Normal','High','Urgent')),
 add column assignees uuid[] not null default '{}' check(cardinality(assignees)<=50),
 add column stage text not null default 'Open' check(stage in ('Open','In progress','Done')),
 add column revision int not null default 1,
 add constraint channel_item_reference check(drive_url is null or (length(drive_url)<=2048 and drive_url ~ '^https://(drive|docs)[.]google[.]com/(document|file|drive|presentation|spreadsheets|forms)/(d|folders)/[A-Za-z0-9_-]+'));
update public.channel_items set stage='Done' where done;
create index channel_items_member on public.channel_items using gin(assignees);
create index channel_items_workspace on public.channel_items(workspace_id,kind,at_time);
grant insert(drive_url,priority,assignees) on public.channel_items to authenticated;
grant update(stage) on public.channel_items to authenticated;

create function nexus_private.validate_item() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' or new.assignees is distinct from old.assignees then
  if new.kind='Events' and cardinality(new.assignees)>0 then raise insufficient_privilege; end if;
  if exists (
   select from unnest(new.assignees) person where not exists(
    select from public.memberships m join public.conversations c on c.workspace_id=m.workspace_id
    where m.workspace_id=new.workspace_id and m.status='active' and m.user_id=person
    and c.id=new.conversation_id and (not c.private or exists(
     select from public.participants p where p.conversation_id=c.id and p.user_id=person
    ))
   )
  ) then raise insufficient_privilege; end if;
  new.assignees:=array(select distinct person from unnest(new.assignees) person order by person);
 end if;
 if tg_op='UPDATE' then
  if new.stage is distinct from old.stage then new.done:=new.stage='Done';
  elsif new.done is distinct from old.done then new.stage:=case when new.done then 'Done' else 'Open' end;
  end if;
  new.revision:=old.revision+1;
 end if;
 return new;
end $$;
revoke all on function nexus_private.validate_item from public,anon,authenticated;
create trigger validate_item before insert or update on public.channel_items for each row execute function nexus_private.validate_item();
alter policy finish_channel_items on public.channel_items using(kind='Tasks'
 and (author=auth.uid() or auth.uid()=any(assignees) or nexus_private.access_level(workspace_id)>=2)
 and nexus_private.writable(workspace_id,conversation_id));
alter publication supabase_realtime add table public.channel_items;
commit;
