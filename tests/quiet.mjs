import { test } from "node:test";
import assert from "node:assert/strict";
import { quiet } from "../app/quiet.ts";
test("quiet hours wrap midnight, end exclusively and honor snoozes", () => {
  const p = {
    quiet_start: "22:00:00",
    quiet_end: "06:30:00",
    snooze_until: null,
  };
  const at = (h, m = 0) => new Date(2026, 11, 16, h, m);
  for (const h of [22, 23, 0, 5, 6]) assert(quiet(p, at(h)));
  assert(!quiet(p, at(6, 30)));
  assert(!quiet(p, at(21, 59)));
  assert(quiet({ ...p, snooze_until: at(14).toISOString() }, at(13)));
  assert(quiet({ ...p, quiet_start: "04:00" }, at(5)));
  assert(!quiet({ ...p, quiet_start: "04:00" }, at(3)));
});
