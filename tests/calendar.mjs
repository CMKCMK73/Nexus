import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { calendarFile } from "../app/ical.ts";
import { calendarResponse } from "../app/server/calendar.ts";
test("calendar export folds UTF-8, escapes titles and omits unrelated metadata", () => {
  const entry = {
    id: randomUUID(),
    at_time: "2027-04-01T13:00:00-04:00",
    created_at: "2026-12-01T14:00:00Z",
    title: "Talk, now; hi\r\nATTENDEE:guest" + "🌊".repeat(90),
    drive_url: "private-file",
  };
  const body = calendarFile([entry]);
  assert.ok(body.includes("DTSTART:20270401T170000Z"));
  assert.ok(body.includes("Talk\\, now\\; hi\\nATTENDEE"));
  assert.ok(!body.includes("\r\nATTENDEE"));
  assert.ok(!body.includes(entry.drive_url));
  for (const line of body.split("\r\n"))
    assert.ok(Buffer.byteLength(line) <= 75);
  assert.ok(body.replaceAll("\r\n ", "").includes("🌊".repeat(90)));
});
test("subscription passes only the digest to storage and fails closed", async () => {
  const token = randomBytes(32).toString("hex");
  const ok = await calendarResponse(token, async (digest) =>
    digest === createHash("sha256").update(token).digest("hex") ? [] : null,
  );
  assert.equal(ok.status, 200);
  assert.ok(ok.headers.get("cache-control").includes("no-store"));
  assert.equal((await calendarResponse("invalid", async () => [])).status, 404);
  assert.equal((await calendarResponse(token, async () => null)).status, 404);
  assert.equal(
    (await calendarResponse(token, async () => Array(1001))).status,
    503,
  );
  const unavailable = await calendarResponse(token, async () => {
    throw Error("secret");
  });
  assert.equal(unavailable.status, 503);
  assert.equal(await unavailable.text(), "Unavailable");
});
