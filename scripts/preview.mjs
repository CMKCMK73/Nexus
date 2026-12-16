// Provision a distinct local-only adult preview. No reusable password is recorded.
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
const local = JSON.parse(
  execFileSync("supabase", ["status", "-o", "json"], {
    stdio: ["ignore", "pipe", "ignore"],
  }),
);
if (
  local.API_URL !== "http://127.0.0.1:54321" ||
  local.linked_project_ref !== "nfghvsuawjftwgnhngox"
)
  throw Error("Expected local Nexus stack");
function sql(statement) {
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "supabase_db_Nexus",
      "psql",
      "-U",
      "postgres",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: statement, stdio: ["pipe", "pipe", "pipe"] },
  )
    .toString()
    .trim();
}
const email = "preview-owner@example.test";
if (
  sql(
    "select count(*) from auth.users where email='preview-owner@example.test'",
  ) !== "0"
) {
  console.log("Preview address already in use. Existing account unchanged.");
  process.exit(0);
}
const admin = createClient(local.API_URL, local.SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const { data, error } = await admin.auth.admin.createUser({
  email,
  password: randomUUID() + "xZ9!",
  email_confirm: true,
});
if (error || !data.user) throw Error("Local preview creation failed");
const id = data.user.id,
  w = randomUUID();
try {
  sql(`begin;
 insert into public.workspaces(id,name) values ('${w}','Wavemakers · Local preview');
 insert into public.memberships(workspace_id,user_id,display_name,status,adult_verified_at)
 values('${w}','${id}','Preview Owner','active',now());
 insert into public.assignments select workspace_id,'${id}',id from public.roles where workspace_id='${w}' and kind='owner';
 insert into public.conversations(workspace_id,name,private,creator) values('${w}','general',false,'${id}');
 commit;`);
} catch {
  await admin.auth.admin.deleteUser(id);
  throw Error("Local preview setup failed");
}
console.log(
  "Local adult preview created. Use Forgot password with the synthetic address in docs/START_HERE.md and open the email in local Mailpit.",
);
