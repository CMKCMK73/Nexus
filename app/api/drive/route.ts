import { writeDrive } from "../../server/drive-write";
import { browse } from "../../server/browse";
import { createClient } from "@supabase/supabase-js";
import { driveConsent } from "../../server/consent";
import { viewerMetadata } from "../../server/viewer";
import { grantStore } from "../../server/grants";
import { validConfig } from "../../model";

const reply = (
  state: string,
  status = 200,
  detail: Record<string, unknown> = {},
) =>
  Response.json(
    { state, ...detail },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
function settings() {
  const origin = process.env.NEXUS_DRIVE_ORIGIN;
  const clientId = process.env.NEXUS_DRIVE_CLIENT_ID,
    clientSecret = process.env.NEXUS_DRIVE_CLIENT_SECRET;
  const secret = process.env.NEXUS_DRIVE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const admin = process.env.NEXUS_DRIVE_DB_KEY;
  if (
    !origin ||
    !clientId ||
    !clientSecret ||
    !secret ||
    !url ||
    !anon ||
    !admin ||
    !validConfig(url, anon)
  )
    return null;
  const key = Buffer.from(secret, "base64");
  if (key.length !== 32 || key.toString("base64") !== secret) return null;
  const local = url === "http://127.0.0.1:54321";
  if (
    local
      ? origin !== "http://127.0.0.1:3000"
      : !url.startsWith("https://") || !/^https:\/\/[\w.-]+$/.test(origin)
  )
    return null;
  return { origin, clientId, clientSecret, key, url, anon, admin };
}
export async function GET() {
  return reply(settings() ? "enabled" : "disabled");
}
export async function POST(req: Request) {
  const c = settings();
  if (!c) return reply("disabled", 404);
  if (
    req.headers.get("origin") !== c.origin ||
    req.headers.get("content-type") !== "application/json"
  )
    return reply("denied", 403);
  const authorization = req.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return reply("denied", 401);
  try {
    if (Number(req.headers.get("content-length")) > 12000)
      return reply("invalid", 413);
    const text = await req.text();
    if (text.length > 12000) return reply("invalid", 413);
    const input = JSON.parse(text);
    const { action, w, state, code, file, message } = input;
    if (
      typeof w !== "string" ||
      !/^([a-f0-9]{8}-([a-f0-9]{4}-){3}[a-f0-9]{12})$/i.test(w)
    )
      return reply("invalid", 400);
    const auth = {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    };
    const client = createClient(c.url, c.anon, {
      auth,
      global: { headers: { Authorization: authorization } },
    });
    const {
      data: { user },
      error,
    } = await client.auth.getUser(authorization.slice(7));
    if (!user || error) return reply("denied", 401);
    const membership = () =>
      client
        .from("memberships")
        .select("status")
        .eq("workspace_id", w)
        .eq("user_id", user.id)
        .eq("status", "active")
        .maybeSingle();
    const member = await membership();
    if (member.error || !member.data) return reply("denied", 403);
    const server = createClient(c.url, c.admin, { auth });
    const provider = driveConsent(server, c);
    const writable = process.env.NEXUS_DRIVE_WRITES === "enabled";
    switch (action) {
      case "create":
      case "move":
      case "rename":
        if (!writable) return reply("disabled", 403);
        return reply(
          await writeDrive(
            user.id,
            w,
            input,
            provider.resolve,
            async () => !!(await membership()).data,
          ),
        );
      case "browse": {
        const { state, ...data } = await browse(
          user.id,
          w,
          input,
          provider.resolve,
          async () => !!(await membership()).data,
        );
        return reply(state, 200, { ...data, writable });
      }
      case "status":
        return reply(
          (await grantStore(server, c.key).resolve(user.id, w))
            ? "connected"
            : "connect",
        );
      case "start":
        return reply("authorize", 200, {
          url: await provider.start(user.id, w),
        });
      case "finish":
        if (typeof state !== "string" || typeof code !== "string")
          return reply("invalid", 400);
        await provider.finish(user.id, w, state, code);
        return reply("connected");
      case "disconnect":
        return reply(await provider.disconnect(user.id, w));
      case "metadata": {
        if (typeof file !== "string" || !Number.isSafeInteger(message))
          return reply("invalid", 400);
        const result = await viewerMetadata(
          client,
          { workspace: w, file, message },
          provider.resolve,
        );
        return reply(
          result.state,
          200,
          result.state === "ready"
            ? { name: result.name, mimeType: result.mimeType }
            : {},
        );
      }
      default:
        return reply("invalid", 400);
    }
  } catch {
    return reply("unavailable", 503);
  }
}
