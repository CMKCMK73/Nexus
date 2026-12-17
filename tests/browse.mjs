import test from "node:test";
import assert from "node:assert/strict";
import { browse } from "../app/server/browse.ts";
import { fileScope } from "../app/server/viewer.ts";
const grant = {
  kind: "individual",
  user: "u",
  workspace: "w",
  connection: "a",
  accessToken: "test",
  scopes: [fileScope],
  expiresAt: Date.now() + 600000,
};
const run = (
  input,
  resolve = async () => grant,
  active = async () => true,
  request = async () => Response.json({ files: [] }),
) => browse("u", "w", input, resolve, active, request);
test("Drive pages escape searches and return only authorized display fields", async () => {
  const result = await run(
    { folder: "abc", term: "O'Neil", cursor: "next" },
    undefined,
    undefined,
    async (url) => {
      assert.equal(
        url.searchParams.get("q"),
        "trashed = false and 'abc' in parents and name contains 'O\\'Neil'",
      );
      assert.equal(url.searchParams.get("pageToken"), "next");
      return Response.json({
        files: [
          {
            id: "f",
            name: "Club",
            mimeType: "application/vnd.google-apps.folder",
            owners: ["private"],
          },
        ],
        nextPageToken: "more",
      });
    },
  );
  assert.deepEqual(result, {
    state: "ready",
    files: [{ id: "f", name: "Club", folder: true }],
    cursor: "more",
  });
});
test("Drive rejects malformed folders, foreign grants and revoked access", async () => {
  assert.equal((await run({ folder: "x' or true" })).state, "invalid");
  for (const change of [
    { workspace: "other" },
    { kind: "central" },
    { scopes: [] },
    { user: "other" },
  ])
    assert.equal(
      (await run({}, async () => ({ ...grant, ...change }))).state,
      "reconnect",
    );
  assert.equal(
    (await run({}, undefined, async () => false)).state,
    "reconnect",
  );
  let n = 0;
  assert.equal(
    (await run({}, async () => ({ ...grant, connection: String(++n) }))).state,
    "reconnect",
  );
  assert.equal(
    (
      await run(
        {},
        undefined,
        undefined,
        async () => new Response(null, { status: 429 }),
      )
    ).state,
    "busy",
  );
});
