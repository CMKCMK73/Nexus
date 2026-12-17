import { test } from "node:test";
import assert from "node:assert/strict";
import { dailyDigest, retryRead } from "../app/digest.ts";
test("daily digest counts each category and source once across retries", () => {
  const entry = {
    category: "Mention",
    source: "1",
    fresh: true,
    happened: new Date(2027, 2, 15, 0, 5).toISOString(),
  };
  const groups = dailyDigest([
    entry,
    entry,
    { ...entry, category: "Reply", fresh: false },
    {
      ...entry,
      source: "2",
      happened: new Date(2027, 2, 14, 23, 55).toISOString(),
    },
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].fresh, 1);
  assert.equal(groups[0].entries.length, 2);
  assert.equal(groups[0].totals.get("Mention"), 1);
});
test("notification reads retry transient failures and stop after invalidation", async () => {
  let count = 0;
  const read = async () => {
    count++;
    if (count === 1) throw Error("offline");
    return count === 2
      ? { error: true, data: null }
      : { data: 42, error: null };
  };
  const delays = [];
  assert.equal(
    await retryRead(
      read,
      () => true,
      async (n) => {
        delays.push(n);
      },
    ),
    42,
  );
  assert.deepEqual(delays, [500, 2000]);
  count = 0;
  assert.equal(
    await retryRead(
      read,
      () => count === 0,
      async () => {},
    ),
    null,
  );
  assert.equal(count, 1);
});
