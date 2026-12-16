import { randomBytes } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { seal, unseal, grantStore } from "../app/server/grants.ts";
import { fileScope } from "../app/server/viewer.ts";
test("encrypted Drive grants are bound to the user, workspace and consent", () => {
  const key = randomBytes(32);
  const binding = { user: "one", workspace: "club", connection: "first" };
  const tokens = {
    accessToken: "synthetic",
    refreshToken: "fixture",
    expiresAt: Date.now() + 60000,
    scopes: [fileScope],
  };
  const sealed = seal(key, binding, tokens);
  assert.notEqual(sealed, seal(key, binding, tokens));
  assert.deepEqual(unseal(key, binding, sealed), tokens);
  for (const prop of Object.keys(binding))
    assert.throws(() => unseal(key, { ...binding, [prop]: "other" }, sealed));
  const bytes = Buffer.from(sealed, "base64url");
  bytes[32] ^= 1;
  assert.throws(() => unseal(key, binding, bytes.toString("base64url")));
  assert.throws(() => unseal(randomBytes(32), binding, sealed));
  assert.throws(() => grantStore({}, Buffer.alloc(0)));
  assert.throws(() => seal(key, binding, { ...tokens, scopes: [] }));
});
