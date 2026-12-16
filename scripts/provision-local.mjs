// Local-only operator helper. The synthetic address must be supplied explicitly.
// No account or workspace membership is granted based on browser metadata.
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
const [workspace, email] = process.argv.slice(2);
if (
  !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(workspace ?? "") ||
  !/^[a-z0-9][a-z0-9.-]{0,48}@example\.test$/.test(email ?? "")
)
  throw Error(
    "Supply a local workspace UUID and a synthetic adult address at example.test",
  );
const status = JSON.parse(
  execFileSync("supabase", ["status", "-o", "json"], {
    stdio: ["ignore", "pipe", "ignore"],
  }),
);
if (
  status.API_URL !== "http://127.0.0.1:54321" ||
  status.linked_project_ref !== "nfghvsuawjftwgnhngox"
)
  throw Error("Expected Nexus local stack");
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const { data: space, error } = await admin
  .from("workspaces")
  .select("id")
  .eq("id", workspace)
  .single();
if (error || !space) throw Error("Unknown local workspace");
const { data, error: createError } = await admin.auth.admin.createUser({
  email,
  password: randomUUID() + "8a!",
  email_confirm: true,
});
if (createError || !data.user)
  throw Error(
    "Cannot provision this address. No existing account was modified.",
  );
try {
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "supabase_db_Nexus",
      "psql",
      "-U",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    {
      input: `insert into nexus_private.clearances(workspace_id,user_id) values ('${workspace}','${data.user.id}');`,
      stdio: ["pipe", "ignore", "ignore"],
    },
  );
} catch {
  await admin.auth.admin.deleteUser(data.user.id);
  throw Error("Could not record local clearance");
}
console.log(
  "Synthetic adult account provisioned. Use First sign-in and local Mailpit. Membership still requires approval or an invitation.",
);
