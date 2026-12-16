import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import test from 'node:test'

test('isolated PostgreSQL membership lifecycle',async t=>{
 const db=new PGlite()
 t.after(()=>db.close())
 const [a,b,c,d,x,y]=Array.from({length:6},()=>crypto.randomUUID())
 await db.exec(`create role anon; create role authenticated;
 create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$
 select current_setting('test.uid',true)::uuid $$;
 grant usage on schema auth to authenticated;
 insert into auth.users values ('${a}'),('${b}'),('${c}'),('${d}');`)
 await db.exec(await readFile('supabase/migrations/202612160001_foundation.sql','utf8'))
 await db.exec(`insert into workspaces(id,name) values ('${x}','First'),('${y}','Second');
 insert into memberships(workspace_id,user_id,display_name,status,adult_verified_at)
 values ('${x}','${a}','Owner','active',now()),('${x}','${b}','Member','active',now()),
 ('${x}','${c}','Admin','active',now()),('${y}','${b}','Member','active',now());
 insert into assignments select workspace_id,case kind when 'owner' then '${a}'::uuid
 when 'admin' then '${c}'::uuid else '${b}'::uuid end,id from roles
 where workspace_id='${x}' and kind in ('owner','admin','parent','coach');`)
 const as=id=>db.exec(`reset role; set test.uid='${id}'; set role authenticated;`)
 const count=async(table,n)=>assert.equal((await db.query('select count(*)::int n from '+table)).rows[0].n,n)
 const deny=sql=>assert.rejects(db.exec(sql),{code:'42501'})
 const change=(id,status)=>`select change_member('${x}','${id}','${status}')`
 await assert.rejects(db.exec(`insert into memberships(workspace_id,user_id,display_name,status) values ('${x}','${d}','Test','active')`),{code:'23514'})
 await assert.rejects(db.exec(`insert into assignments select '${x}','${b}',id from roles where workspace_id='${y}'`),{code:'23503'})
 await db.exec('set role anon')
 await deny('select * from workspaces')
 await as(d)
 for(const table of ['workspaces','memberships','roles','assignments']) await count(table,0)
 await as(b)
 await count('workspaces',2)
 await deny('update memberships set status=\'active\'')
 await deny('delete from assignments')
 await deny(change(a,'suspended'))
 assert.equal((await db.query(`update memberships set bio='edited' where workspace_id='${x}' returning user_id`)).rows.length,1)
 await as(c)
 await deny(change(a,'suspended'))
 await deny(change(c,'revoked'))
 await db.exec(change(b,'suspended'))
 await as(b)
 await count('workspaces',1)
 await count('assignments',0)
 await count('membership_audit',0)
 await as(a)
 await count('workspaces',1)
 await db.exec(change(b,'active'))
 await as(b)
 await count('assignments',4)
 await as(a)
 await db.exec(change(b,'revoked'))
 await deny(change(b,'active'))
 await count('membership_audit',3)
 await as(b)
 await count('memberships',1)
})
