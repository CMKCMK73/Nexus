import { execFileSync, spawn } from "node:child_process";
const status = JSON.parse(
  execFileSync("supabase", ["status", "-o", "json"], {
    stdio: ["ignore", "pipe", "ignore"],
  }),
);
if (status.API_URL !== "http://127.0.0.1:54321")
  throw Error("Expected local Nexus stack");
const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
    status.PUBLISHABLE_KEY || status.ANON_KEY,
  NEXT_TELEMETRY_DISABLED: "1",
};
const child = spawn(
  "node",
  [
    "node_modules/next/dist/bin/next",
    process.argv[2] || "dev",
    ...process.argv.slice(3),
  ],
  { stdio: "inherit", env },
);
child.on("exit", (code) => process.exit(code ?? 1));
