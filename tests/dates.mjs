import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dateKey,
  occurrences,
  period,
  navigate,
  localInstant,
} from "../app/dates.ts";
test("calendar ranges include leap day and navigate year boundaries", () => {
  const day = new Date(2028, 1, 29);
  const month = period(day, "Month");
  assert.equal(month.days.length, 29);
  assert.equal(dateKey(month.end), "2028-03-01");
  assert.equal(
    dateKey(navigate(new Date(2028, 11, 31), "Month", 1)),
    "2029-01-01",
  );
  assert.equal(period(day, "Week").start.getDay(), 0);
  assert.equal(period(day, "Agenda").days.length, 30);
});
test("local calendar days follow DST and reject nonexistent local times", () => {
  const tz = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    for (const [month, date, hours] of [
      [2, 14, 23],
      [10, 7, 25],
    ]) {
      const { start, end } = period(new Date(2027, month, date), "Day");
      assert.equal(end - start, hours * 3600000);
    }
    assert.equal(localInstant("2027-03-14T02:30"), null);
    assert.equal(localInstant("2027-03-14T03:30"), "2027-03-14T07:30:00.000Z");
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});
test("recurrence keeps local hours and restores the requested month day", () => {
  const tz = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    assert.deepEqual(occurrences("2027-03-07T10:00", "Weekly", 2), [
      "2027-03-07T15:00:00.000Z",
      "2027-03-14T14:00:00.000Z",
    ]);
    assert.equal(occurrences("2027-03-07T02:30", "Weekly", 3), null);
    assert.deepEqual(
      occurrences("2028-01-31T12:00", "Monthly", 3).map((v) => v.slice(0, 10)),
      ["2028-01-31", "2028-02-29", "2028-03-31"],
    );
    assert.equal(occurrences("2028-01-31T12:00", "Daily", 53), null);
    assert.equal(
      occurrences("2028-01-31T12:00", "Every two weeks", 3)[2].slice(0, 10),
      "2028-02-28",
    );
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});
