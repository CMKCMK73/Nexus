import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

export const host = "127.0.0.1";
export const people = [
  {
    label: "Owner",
    name: "Alex Rivera",
    role: "owner",
    port: 3101,
    help: "Manage roles and channel access. Open staff and post announcements.",
  },
  {
    label: "Coach",
    name: "Jordan Lee",
    role: "coach",
    port: 3102,
    help: "Join staff and post in practice. Read announcements without editing them.",
  },
  {
    label: "Guest",
    name: "Taylor Brooks",
    role: "guest",
    port: 3103,
    help: "Chat in general. Read practice and announcements. Staff starts hidden.",
  },
];
function sql(input) {
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "supabase_db_Nexus",
      "psql",
      "-X",
      "-qAt",
      "-U",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] },
  ).trim();
}
export async function prepare() {
  const status = JSON.parse(
    execFileSync("supabase", ["status", "-o", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
  if (
    status.API_URL !== "http://127.0.0.1:54321" ||
    status.linked_project_ref !== "nfghvsuawjftwgnhngox"
  )
    throw Error("Expected the local Nexus database");
  const params = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, params)
    .auth.admin;
  const publicKey = status.PUBLISHABLE_KEY || status.ANON_KEY;
  const workspace = "0c00e76e-4d47-4c11-ac9a-a07db3356583";
  const marker = "nexus-browser-lab-v1";
  const accounts = people.map((person) => ({
    ...person,
    email: "lab-" + person.role + "@example.test",
    password: randomUUID() + "a9!",
  }));
  const existing =
    sql(
      "select count(*) from public.workspaces where id='" + workspace + "'",
    ) === "1";
  const created = [];
  try {
    for (const account of accounts) {
      const { email, password } = account;
      if (existing) {
        const id = sql(
          `select u.id from auth.users u join public.memberships m on m.user_id=u.id where m.workspace_id='${workspace}' and u.email='${email}' and u.raw_app_meta_data->>'fixture'='${marker}' and not exists(select from public.memberships other where other.user_id=u.id and other.workspace_id<>'${workspace}')`,
        );
        if (!id)
          throw Error("Lab account mismatch. Existing accounts protected.");
        account.id = id;
      } else {
        const { data, error } = await admin.createUser({
          email,
          password,
          email_confirm: true,
          app_metadata: { fixture: marker },
        });
        if (error || !data.user)
          throw Error("Could not create isolated lab users.");
        account.id = data.user.id;
        created.push(account.id);
      }
    }
    if (existing) {
      for (const a of accounts) {
        const { error } = await admin.updateUserById(a.id, {
          password: a.password,
        });
        if (error) throw Error("Could not renew a lab login");
      }
    } else {
      const [owner, coach] = accounts;
      sql(`begin;
 insert into workspaces(id,name) values ('${workspace}','Nexus · Test club');
 ${accounts
   .map(
     (a) => `
 insert into memberships(workspace_id,user_id,display_name,status,adult_verified_at) values ('${workspace}','${a.id}','${a.name}','active',now());
 insert into assignments select workspace_id,'${a.id}',id from roles where workspace_id='${workspace}' and kind='${a.role}';`,
   )
   .join("")}
 insert into conversations (workspace_id,name,creator,private,announcements,category,description,position) values
 ('${workspace}','general','${owner.id}',false,false,'Club','Everyone can post here.',0),
 ('${workspace}','announcements','${owner.id}',false,true,'Club','Owner announcements.',1),
 ('${workspace}','practice','${owner.id}',false,true,'Club','Coach and owner updates.',2),
 ('${workspace}','staff','${owner.id}',true,false,'Private','Private planning.',3);
 insert into participants select workspace_id,id,unnest(array['${owner.id}'::uuid,'${coach.id}'::uuid]) from conversations where workspace_id='${workspace}' and name='staff';
 insert into channel_posters select c.workspace_id,c.id,r.id from conversations c join roles r using(workspace_id) where c.workspace_id='${workspace}' and c.name='practice' and r.kind='coach';
 commit;`);
    }
  } catch (e) {
    for (const id of created) await admin.deleteUser(id);
    throw e;
  }
  const endpoint = status.API_URL;
  return {
    endpoint,
    publicKey,
    async login(port) {
      const a = accounts.find((person) => person.port === port);
      if (!a) return null;
      const { data, error } = await createClient(
        endpoint,
        publicKey,
        params,
      ).auth.signInWithPassword({ email: a.email, password: a.password });
      if (error || data.user?.id !== a.id || !data.session) return null;
      return {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      };
    },
  };
}
