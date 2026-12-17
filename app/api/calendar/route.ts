import { createClient } from "@supabase/supabase-js";
import { calendarResponse } from "../../server/calendar";
import { validConfig } from "../../model";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const origin = process.env.NEXUS_CALENDAR_ORIGIN;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXUS_CALENDAR_DB_KEY;
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const request = new URL(req.url);
  const enabled = !!(
    origin &&
    url &&
    publicKey &&
    key &&
    origin === request.origin &&
    validConfig(url, publicKey) &&
    (url === "http://127.0.0.1:54321"
      ? origin === "http://127.0.0.1:3000"
      : /^https:\/\/[a-zA-Z0-9.-]+$/.test(origin))
  );
  if (!request.search)
    return Response.json(
      { enabled },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  if (!enabled || !url || !key)
    return new Response("Unavailable", {
      status: 404,
      headers: { "Cache-Control": "private, no-store" },
    });
  return calendarResponse(
    request.searchParams.get("feed") ?? "",
    async (hash_value) => {
      const db = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const result = await db.rpc("read_calendar", { hash_value });
      if (result.error) throw Error("Unavailable");
      return result.data;
    },
  );
}
