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
    connection: "a",
    files: [
      {
        id: "f",
        name: "Club",
        mimeType: "application/vnd.google-apps.folder",
        folder: true,
        canRename: false,
        canAdd: false,
      },
    ],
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
import { writeDrive } from "../app/server/drive-write.ts";
const create = {
  action: "create",
  name: " Notes ",
  connection: "a",
  folder: "club",
  kind: "document",
};
test("Drive writes limit payload and destination", async () => {
  for (const kind of [
    "document",
    "spreadsheet",
    "presentation",
    "folder",
    "rename",
  ]) {
    const rename = kind === "rename";
    const calls = [];
    const result = await writeDrive(
      "u",
      "w",
      {
        ...create,
        kind,
        ...(rename ? { action: "rename", file: "club" } : {}),
        permissions: ["public"],
      },
      async () => grant,
      async () => true,
      async (url, opts) => {
        if (!opts.method)
          return Response.json({
            id: "club",
            trashed: false,
            mimeType: "application/vnd.google-apps.folder",
            capabilities: { canRename: true, canAddChildren: true },
          });
        calls.push([opts.method, JSON.parse(opts.body)]);
        return Response.json({ id: "created" });
      },
    );
    assert.equal(result, "saved");
    assert.deepEqual(calls, [
      rename
        ? ["PATCH", { name: "Notes" }]
        : [
            "POST",
            {
              name: "Notes",
              mimeType: "application/vnd.google-apps." + kind,
              parents: ["club"],
            },
          ],
    ]);
  }
});
test("Drive refuses invalid destinations, shortcuts, denied edits and revoked membership", async () => {
  for (const [changes, meta, active] of [
    [{ folder: "../other" }, {}, true],
    [{ connection: "other" }, {}, true],
    [{ kind: "shortcut" }, {}, true],
    [{ action: "rename", file: "club" }, { canRename: false }, true],
    [{}, { canAddChildren: true }, true],
    [{ folder: "" }, {}, false],
  ]) {
    let writes = 0;
    const result = await writeDrive(
      "u",
      "w",
      { ...create, ...changes },
      async () => grant,
      async () => active,
      async (url, opts) => {
        if (opts.method) writes++;
        return Response.json({
          id: "club",
          trashed: false,
          mimeType: "application/vnd.google-apps.shortcut",
          capabilities: meta,
        });
      },
    );
    assert.notEqual(result, "saved");
    assert.equal(writes, 0);
  }
});
