begin;
create function public.forward_post(mid bigint,destination uuid,token uuid) returns bigint
language plpgsql security definer set search_path='' as $$
declare original public.messages; target public.conversations;
begin
 select * into original from public.messages where id=mid and not removed;
 if not found or not nexus_private.can_read(original.workspace_id,original.conversation_id) then raise insufficient_privilege;end if;
 select * into target from public.conversations where id=destination and workspace_id=original.workspace_id;
 if not found or not nexus_private.writable(original.workspace_id,destination) then raise insufficient_privilege;end if;
 if exists(select from public.conversations where id=original.conversation_id and private)
 and (not target.private or exists(select from public.participants p where p.conversation_id=destination
 and not exists(select from public.participants s where s.conversation_id=original.conversation_id and s.user_id=p.user_id))) then raise insufficient_privilege;end if;
 return public.post_message(original.workspace_id,destination,token,'[Forwarded message](#message-'||mid||')');
end $$;
create function public.set_participant(c uuid,person uuid,include boolean) returns void
language plpgsql security definer set search_path='' as $$
declare r public.conversations;
begin
 select * into r from public.conversations where id=c for update;
 if not found or not r.private or r.direct_key is not null or not nexus_private.can_read(r.workspace_id,c)
 or not(nexus_private.access_level(r.workspace_id)>=2 or (r.creator=auth.uid() and nexus_private.allowed(r.workspace_id,'channels')))
 or person in (r.creator,auth.uid()) or include is null then raise insufficient_privilege;end if;
 if include then
 insert into public.participants select r.workspace_id,c,person from public.memberships where workspace_id=r.workspace_id and user_id=person and status='active';
 else delete from public.participants where conversation_id=c and user_id=person;end if;
 if not found then raise insufficient_privilege;end if;
 insert into public.settings_audit(workspace_id,actor,detail) values(r.workspace_id,auth.uid(),jsonb_build_object('room',c,'subject',person,'included',include));
end $$;
revoke all on function public.forward_post,public.set_participant from public,anon;
grant execute on function public.forward_post,public.set_participant to authenticated;
commit;
