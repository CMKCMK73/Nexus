begin;
alter table public.conversations add column season text check(length(trim(season)) between 1 and 60);
create function public.team_season(c uuid,label text,closing boolean,next_title text,people uuid[])
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.conversations; successor uuid;
begin
 select * into r from public.conversations where id=c and private and category='Teams' and direct_key is null for update;
 if not found or not nexus_private.can_read(r.workspace_id,c) or closing is null or r.archived=closing
 or not (nexus_private.access_level(r.workspace_id)>=2 or (r.creator=auth.uid() and nexus_private.allowed(r.workspace_id,'channels')))
 then raise insufficient_privilege;end if;
 if closing and nullif(trim(label),'') is null then raise exception 'Enter the season';end if;
 if closing and nullif(trim(next_title),'') is not null then
 successor:=public.create_team(r.workspace_id,next_title,people,'General','{}');
 end if;
 perform public.room_settings(c,r.name,r.category,r.description,closing,r.announcements,r.expires_at,r.position);
 if closing then update public.conversations set season=trim(label) where id=c;end if;
 return successor;
end $$;
revoke all on function public.team_season from public,anon;
grant execute on function public.team_season to authenticated;
commit;
