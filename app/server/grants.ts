import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import type { Client } from "../api";
import { fileScope } from "./viewer.ts";

type Binding = { user: string; workspace: string; connection: string };
type Tokens = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scopes: string[];
};
function aad({ user, workspace, connection }: Binding) {
  return Buffer.from(
    JSON.stringify([
      "nexus",
      "drive",
      "individual",
      1,
      user,
      workspace,
      connection,
    ]),
  );
}
function validate(tokens: Tokens) {
  if (
    !tokens.accessToken ||
    typeof tokens.accessToken !== "string" ||
    !tokens.refreshToken ||
    typeof tokens.refreshToken !== "string" ||
    !Number.isSafeInteger(tokens.expiresAt) ||
    !Array.isArray(tokens.scopes) ||
    !tokens.scopes.includes(fileScope)
  )
    throw Error("Invalid delegated credentials");
}
export function seal(key: Buffer, binding: Binding, tokens: Tokens) {
  validate(tokens);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(binding));
  const bytes = Buffer.concat([
    cipher.update(JSON.stringify(tokens), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString("base64url");
}
export function unseal(
  key: Buffer,
  binding: Binding,
  envelope: string,
): Tokens {
  try {
    const data = Buffer.from(envelope, "base64url");
    const cipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12), {
      authTagLength: 16,
    });
    cipher.setAAD(aad(binding));
    cipher.setAuthTag(data.subarray(12, 28));
    const value = JSON.parse(
      Buffer.concat([
        cipher.update(data.subarray(28)),
        cipher.final(),
      ]).toString("utf8"),
    );
    validate(value);
    return value;
  } catch {
    throw Error("Cannot open delegated credentials");
  }
}
// Server-only. The caller supplies an independent encryption key and a server
// client. Use the authenticated identity from the request, never an input ID.
export function grantStore(server: Client, key: Buffer) {
  if (key.length !== 32) throw Error("Expected a 256-bit Drive key");
  async function read(user: string, workspace: string) {
    const { data, error } = await server
      .rpc("read_drive_grant", { w: workspace, account: user })
      .maybeSingle<{ connection_id: string; envelope: string }>();
    if (error) throw Error("Could not read delegated credentials");
    if (!data) return null;
    const binding = { user, workspace, connection: data.connection_id };
    const tokens = unseal(key, binding, data.envelope);
    return { binding, tokens };
  }
  return {
    async save(
      user: string,
      workspace: string,
      tokens: Tokens,
      previous: string | null = null,
    ) {
      const connection = randomUUID();
      const sealed = seal(key, { user, workspace, connection }, tokens);
      const { data, error } = await server.rpc("write_drive_grant", {
        w: workspace,
        account: user,
        connection,
        sealed,
        previous,
      });
      if (error || data !== true) throw Error("Grant unavailable or changed");
      return connection;
    },
    async resolve(user: string, workspace: string) {
      const entry = await read(user, workspace);
      if (!entry) return null;
      const {
        binding,
        tokens: { accessToken, expiresAt, scopes },
      } = entry;
      return {
        ...binding,
        kind: "individual" as const,
        accessToken,
        expiresAt,
        scopes,
      };
    },
    async take(binding: Binding) {
      const current = await read(binding.user, binding.workspace);
      if (
        !current ||
        current.binding.connection !== binding.connection ||
        !(await this.remove(binding))
      )
        return null;
      return current.tokens.refreshToken;
    },
    async renew(
      binding: Binding,
      refresh: (tokens: Tokens) => Promise<Tokens | null>,
    ) {
      const { user, workspace, connection } = binding;
      const current = await read(user, workspace);
      if (!current || current.binding.connection !== connection)
        return this.resolve(user, workspace);
      const next = await refresh(current.tokens);
      if (!next) await this.remove(binding);
      else {
        try {
          await this.save(user, workspace, next, connection);
        } catch {
          const latest = await this.resolve(user, workspace);
          if (latest?.connection === connection)
            throw Error("Refresh unavailable");
          return latest;
        }
      }
      return this.resolve(user, workspace);
    },
    async remove({ user, workspace, connection }: Binding) {
      const { data, error } = await server.rpc("remove_drive_grant", {
        w: workspace,
        account: user,
        connection,
      });
      if (error) throw Error("Could not remove delegated credentials");
      return data === true;
    },
  };
}
