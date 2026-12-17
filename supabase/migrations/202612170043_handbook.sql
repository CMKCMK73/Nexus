begin;
create table public.handbook(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces on delete cascade,
 section text not null check(section in ('Getting started','Policies','Reference')),
 title text not null check(length(trim(title)) between 1 and 120),
 drive_url text not null check(length(drive_url)<=2048 and drive_url ~ '^https://(drive|docs)[.]google[.]com/'),
 position int not null check(position between 0 and 999),
 retired boolean not null default false,
 revision int not null default 1
);
create index handbook_order on public.handbook(workspace_id,position,title);
alter table public.handbook enable row level security;
revoke all on public.handbook from public,anon,authenticated;
grant select on public.handbook to authenticated;
create policy handbook_audience on public.handbook for select to authenticated using(nexus_private.access_level(workspace_id)>=case when retired then 2 else 1 end);
create function public.publish_reference(w uuid,entry uuid,heading text,category text,drive text,ordering int,hidden boolean,expected int)
returns uuid language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 if nexus_private.access_level(w)<2 then raise insufficient_privilege;end if;
 if entry is null then
 insert into public.handbook(workspace_id,title,section,drive_url,position) values(w,trim(heading),category,drive,ordering) returning id into target;
 else
 update public.handbook set title=trim(heading),section=category,drive_url=drive,position=ordering,retired=hidden,revision=revision+1
 where id=entry and workspace_id=w and revision=expected returning id into target;
 if not found then raise exception 'Stale handbook';end if;
 end if;
 insert into public.settings_audit(workspace_id,actor,detail) values(w,auth.uid(),jsonb_build_object('handbook',target,'retired',hidden));
 return target;
end $$;
revoke all on function public.publish_reference from public,anon;
grant execute on function public.publish_reference to authenticated;
commit;
