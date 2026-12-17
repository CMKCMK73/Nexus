begin;
alter table public.channel_items
 add column steps text[] not null default '{}',
 add column completed_steps integer[] not null default '{}',
 add column labels text[] not null default '{}',
 add constraint task_fields check(kind='Tasks' or (cardinality(steps)=0 and cardinality(completed_steps)=0 and cardinality(labels)=0));
grant insert(labels,steps),update(labels,steps,completed_steps) on public.channel_items to authenticated;
create index task_labels on public.channel_items using gin(labels);
create function nexus_private.check_steps() returns trigger language plpgsql set search_path='' as $$
begin
 if cardinality(new.steps)>40 or cardinality(new.labels)>10 or cardinality(new.completed_steps)>cardinality(new.steps)
 or exists(select from unnest(new.steps) x where x is null or length(trim(x)) not between 1 and 140)
 or exists(select from unnest(new.labels) x where x is null or length(trim(x)) not between 1 and 32)
 or (select count(distinct lower(trim(x))) from unnest(new.labels) x)<>cardinality(new.labels)
 or (select count(distinct i) from unnest(new.completed_steps) i where i between 1 and cardinality(new.steps))<>cardinality(new.completed_steps)
 then raise exception 'Invalid task details';end if;
 new.labels:=array(select trim(x) from unnest(new.labels) x);
 new.steps:=array(select trim(x) from unnest(new.steps) x);
 new.completed_steps:=array(select i from unnest(new.completed_steps) i order by i);
 return new;
end $$;
revoke all on function nexus_private.check_steps from public,anon,authenticated;
create trigger check_steps before insert or update of labels,steps,completed_steps on public.channel_items for each row execute function nexus_private.check_steps();
commit;
