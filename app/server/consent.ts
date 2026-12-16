import { createHash, createHmac, randomBytes } from "node:crypto";
import type { Client } from "../api";
import { grantStore } from "./grants.ts";
import { fileScope } from "./viewer.ts";

type Config = {
  origin: string;
  clientId: string;
  clientSecret: string;
  key: Buffer;
};
const digest = (value: string) => createHash("sha256").update(value);
const base = "https://oauth2.googleapis.com/";
export function driveConsent(
  server: Client,
  config: Config,
  request: typeof fetch = fetch,
) {
  const { key, clientId, clientSecret, origin } = config;
  const store = grantStore(server, key);
  const redirect = origin + "/drive-return";
  const verifier = (user: string, w: string, state: string) =>
    createHmac("sha256", key)
      .update(
        JSON.stringify(["drive-pkce", clientId, redirect, user, w, state]),
      )
      .digest("base64url");
  async function challenge(
    user: string,
    w: string,
    state: string,
    consume: boolean,
  ) {
    const { data, error } = await server.rpc("drive_challenge", {
      account: user,
      w,
      fingerprint: digest(state).digest("hex"),
      consume,
    });
    if (error || !data) throw Error("Consent unavailable");
  }
  async function send(
    endpoint: "token" | "revoke",
    fields: Record<string, string>,
  ) {
    return request(base + endpoint, {
      method: "POST",
      body: new URLSearchParams(fields),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
  }
  async function exchange(
    fields: Record<string, string>,
    prior?: { refreshToken: string; scopes: string[] },
  ) {
    const response = await send("token", {
      ...fields,
      client_id: clientId,
      client_secret: clientSecret,
    });
    const data = await response.json();
    if (!response.ok) {
      if (data?.error === "invalid_grant") return null;
      throw Error("Provider unavailable");
    }
    const scopes =
      typeof data.scope === "string" ? data.scope.split(" ") : prior?.scopes;
    const refreshToken = data.refresh_token ?? prior?.refreshToken;
    if (
      !scopes?.includes(fileScope) ||
      !refreshToken ||
      data.token_type !== "Bearer" ||
      typeof data.access_token !== "string" ||
      !data.access_token ||
      !Number.isSafeInteger(data.expires_in) ||
      data.expires_in <= 0
    )
      throw Error("Consent incomplete");
    return {
      accessToken: data.access_token as string,
      refreshToken,
      expiresAt: Date.now() + data.expires_in * 1000,
      scopes,
    };
  }
  return {
    async start(user: string, w: string) {
      const state = randomBytes(32).toString("base64url");
      await challenge(user, w, state, false);
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirect,
        response_type: "code",
        scope: fileScope,
        state,
        access_type: "offline",
        prompt: "consent select_account",
        code_challenge: digest(verifier(user, w, state)).digest("base64url"),
        code_challenge_method: "S256",
      }).toString();
      return url.href;
    },
    async finish(user: string, w: string, state: string, code: string) {
      if (!/^[\w-]{43}$/.test(state) || !code || code.length > 4096)
        throw Error("Invalid callback");
      await challenge(user, w, state, true);
      const previous = await store.resolve(user, w);
      const tokens = await exchange({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirect,
        code_verifier: verifier(user, w, state),
      });
      if (!tokens) throw Error("Expired code");
      await store.save(user, w, tokens, previous?.connection ?? null);
    },
    async resolve(user: string, w: string) {
      const grant = await store.resolve(user, w);
      if (!grant || grant.expiresAt > Date.now() + 60000) return grant;
      const updated = await store.renew(grant, async (tokens) =>
        exchange(
          { grant_type: "refresh_token", refresh_token: tokens.refreshToken },
          tokens,
        ),
      );
      return updated;
    },
    async disconnect(user: string, w: string) {
      const current = await store.resolve(user, w);
      if (!current) return "disconnected";
      const token = await store.take(current);
      if (!token) return "changed";
      try {
        const response = await send("revoke", { token });
        if (response.ok) return "disconnected";
      } catch {
        /* Local removal persists even during a provider outage. */
      }
      return "local-only";
    },
  };
}
