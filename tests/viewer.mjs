import test from "node:test";
import assert from "node:assert/strict";
import { viewerMetadata, fileScope } from "../app/server/viewer.ts";
const source = { workspace: "test", message: 18, file: "ref-1" };
const grant = {
  kind: "individual",
  workspace: "test",
  user: "viewer",
  connection: "one",
  scopes: [fileScope],
  accessToken: "synthetic",
  expiresAt: Date.now() + 3600000,
};
const body = "https://docs.google.com/document/d/ref-1/edit?resourcekey=test";
const item = {
  id: "ref-1",
  name: "Research",
  mimeType: "application/pdf",
  trashed: false,
};
function client(read = () => ({ body })) {
  return {
    auth: { getUser: async () => ({ data: { user: { id: "viewer" } } }) },
    from(table) {
      assert.equal(table, "messages");
      const filters = {};
      return {
        select() {
          return this;
        },
        eq(k, v) {
          filters[k] = v;
          return this;
        },
        async maybeSingle() {
          assert.deepEqual(filters, {
            workspace_id: "test",
            id: 18,
            removed: false,
          });
          return { data: read() };
        },
      };
    },
  };
}
test("viewer metadata requests only an authorized reference and returns an allowlist", async () => {
  let observed;
  const result = await viewerMetadata(
    client(),
    source,
    async () => grant,
    async (url, options) => {
      observed = { url, options };
      return Response.json({
        ...item,
        owners: ["omitted"],
        webViewLink: "private",
      });
    },
  );
  assert.deepEqual(result, {
    state: "ready",
    name: item.name,
    mimeType: item.mimeType,
  });
  assert.equal(
    observed.url.origin + observed.url.pathname,
    "https://www.googleapis.com/drive/v3/files/ref-1",
  );
  assert.equal(
    observed.options.headers.get("X-Goog-Drive-Resource-Keys"),
    "ref-1/test",
  );
  assert.equal(
    observed.options.headers.get("Authorization"),
    "Bearer synthetic",
  );
  assert.equal(observed.options.redirect, "error");
  assert.equal(observed.options.cache, "no-store");
});
test("unreadable posts, stale grants, central tokens and account mixups never reach Google", async () => {
  let calls = 0;
  const fetcher = async () => {
    calls++;
    return Response.json(item);
  };
  for (const patch of [
    { kind: "central" },
    { workspace: "other" },
    { user: "other" },
    { expiresAt: 1 },
    { scopes: [] },
  ]) {
    const r = await viewerMetadata(
      client(),
      source,
      async () => ({ ...grant, ...patch }),
      fetcher,
    );
    assert.ok(["unavailable", "reconnect"].includes(r.state));
  }
  for (const post of [null, { body: "removed reference" }]) {
    assert.equal(
      (
        await viewerMetadata(
          client(() => post),
          source,
          async () => grant,
          fetcher,
        )
      ).state,
      "unavailable",
    );
  }
  assert.equal(
    (await viewerMetadata(client(), source, async () => null, fetcher)).state,
    "connect",
  );
  assert.equal(calls, 0);
});
test("revoke, edit or account switch while loading discards private metadata", async () => {
  for (const change of ["revoke", "edit", "switch"]) {
    let done = false;
    const result = await viewerMetadata(
      client(() =>
        done && change === "edit" ? { body: "changed" } : { body },
      ),
      source,
      async () =>
        !done || change === "edit"
          ? grant
          : change === "switch"
            ? { ...grant, connection: "two" }
            : null,
      async () => {
        done = true;
        return Response.json(item);
      },
    );
    assert.deepEqual(result, { state: "unavailable" });
  }
});
test("Drive errors, shortcuts and trash never leak provider payloads", async () => {
  for (const [status, state] of [
    [401, "reconnect"],
    [403, "unavailable"],
    [404, "unavailable"],
    [429, "retry"],
    [503, "retry"],
  ]) {
    assert.deepEqual(
      await viewerMetadata(
        client(),
        source,
        async () => grant,
        async () => new Response("private", { status }),
      ),
      { state },
    );
  }
  for (const [patch, state] of [
    [{ id: "other" }, "unavailable"],
    [{ trashed: true }, "unavailable"],
    [{ mimeType: "application/vnd.google-apps.shortcut" }, "shortcut"],
  ]) {
    assert.deepEqual(
      await viewerMetadata(
        client(),
        source,
        async () => grant,
        async () => Response.json({ ...item, ...patch }),
      ),
      { state },
    );
  }
});
