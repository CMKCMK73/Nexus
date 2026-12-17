import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID, createHash } from "node:crypto";

test("restore a synthetic workspace and recheck access across the migration chain", async () => {
  const [owner, member, w, c, token] = Array.from({ length: 5 }, () =>
    randomUUID(),
  );
  const source = new PGlite();
  let snapshot;
  try {
    // Auth, publication and cron are provider interfaces. No external identities,
    // replication or scheduled jobs run in this in-memory database.
    await source.exec(`create role authenticated;create role anon;create role service_role;
 create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid',true)::uuid$$;
 grant usage on schema auth to authenticated;
 create publication supabase_realtime;
 create schema cron; create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;`);
    const dir = "supabase/migrations/";
    for (const file of (await readdir(dir))
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      const sql = (await readFile(dir + file, "utf8")).replace(
        "create extension if not exists pg_cron;",
        "",
      );
      try {
        await source.exec(sql);
      } catch (e) {
        throw Error(file + " " + e.message);
      }
    }
    await source.exec(`insert into auth.users(id) values('${owner}'),('${member}');
 insert into workspaces(id,name) values('${w}','Restore drill');
 insert into memberships(workspace_id,user_id,display_name,status,adult_verified_at) values
 ('${w}','${owner}','Example owner','active',now()),('${w}','${member}','Example guest','active',now());
 insert into assignments select workspace_id,'${owner}',id from roles where workspace_id='${w}' and kind='owner';
 insert into conversations(id,workspace_id,name,private,creator) values('${c}','${w}','Private team',true,'${owner}');
 insert into participants values('${w}','${c}','${owner}');
 set test.uid='${owner}';set role authenticated;
 select public.post_message('${w}','${c}','${token}','Retained fixture');
 reset role;`);
    snapshot = await source.dumpDataDir();
  } finally {
    await source.close();
  }
  const bytes = Buffer.from(await snapshot.arrayBuffer());
  const digest = (data) => createHash("sha256").update(data).digest("hex");
  const fingerprint = digest(bytes);
  const copy = new Blob([bytes]);
  assert.equal(digest(Buffer.from(await copy.arrayBuffer())), fingerprint);
  const db = new PGlite({ loadDataDir: copy });
  try {
    const check = async (id) => {
      await db.exec(`reset role; set test.uid='${id}';set role authenticated;`);
    };
    await check(member);
    assert.deepEqual((await db.query("select id from messages")).rows, []);
    await assert.rejects(db.query("select * from nexus_private.reports"), {
      code: "42501",
    });
    await check(owner);
    await db.query("select public.post_message($1,$2,$3,$4)", [
      w,
      c,
      token,
      "Retained fixture",
    ]);
    assert.deepEqual((await db.query("select body from messages")).rows, [
      { body: "Retained fixture" },
    ]);
    const privateTables = await db.query(
      "select tablename from pg_tables where schemaname in ('public','nexus_private') and not rowsecurity",
    );
    assert.deepEqual(privateTables.rows, []);
    const grants = await db.query(
      "select table_name from information_schema.role_table_grants where table_schema='nexus_private' and grantee in ('anon','authenticated','PUBLIC')",
    );
    assert.deepEqual(grants.rows, []);
    await db.exec("reset role; set role anon");
    await assert.rejects(db.query("select * from nexus_private.clearances"), {
      code: "42501",
    });
  } finally {
    await db.close();
  }
});
