begin;
create function public.create_team(w uuid,title text,people uuid[],template text,starters text[])
returns uuid language plpgsql security invoker set search_path='' as $$
declare room uuid;
begin
 if template is null or template not in ('General','Partnership','Research','Speech','Coaching','Board','Tournament')
 or cardinality(starters)>10 or exists(select from unnest(starters) t where t is null or length(trim(t)) not between 1 and 140)
 or not exists(select from unnest(people) p where p<>auth.uid())
 then raise exception 'Invalid team';end if;
 room:=public.team_channel(w,title,people);
 perform public.room_settings(room,title,'Teams',template||' team',false,false,null,0);
 insert into public.channel_items(workspace_id,conversation_id,author,kind,title,labels)
 select w,room,auth.uid(),'Tasks',trim(t),array[template] from unnest(starters) t;
 return room;
end $$;
revoke all on function public.create_team from public,anon;
grant execute on function public.create_team to authenticated;
commit;
