import { createHash } from "node:crypto";
import { calendarFile, type CalendarEntry } from "../ical.ts";

export async function calendarResponse(
  token: string,
  fetchRows: (hash: string) => Promise<CalendarEntry[] | null>,
) {
  const headers = {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
  const unavailable = (status: number) =>
    new Response("Unavailable", { headers, status });
  if (!/^[0-9a-f]{64}$/.test(token)) return unavailable(404);
  try {
    const rows = await fetchRows(
      createHash("sha256").update(token).digest("hex"),
    );
    if (!rows) return unavailable(404);
    if (rows.length > 1000) return unavailable(503);
    return new Response(calendarFile(rows), {
      headers: {
        ...headers,
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'attachment; filename="nexus.ics"',
      },
    });
  } catch {
    return unavailable(503);
  }
}
