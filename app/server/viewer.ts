import { driveLinks } from "../drive.ts";
import type { Client } from "../api";

export const fileScope = "https://www.googleapis.com/auth/drive.file";
type Source = { workspace: string; message: number; file: string };
type Grant = {
  kind: "individual";
  user: string;
  workspace: string;
  connection: string;
  scopes: string[];
  accessToken: string;
  expiresAt: number;
};
export type Resolve = (user: string, workspace: string) => Promise<Grant | null>;
type Result =
  | { state: "ready"; name: string; mimeType: string }
  | { state: "unavailable" | "connect" | "reconnect" | "retry" | "shortcut" };
// Call with a request-scoped Supabase client using the viewer's JWT and a
// server-side grant resolver. A request body must never supply a grant or user ID.
export async function viewerMetadata(
  client: Client,
  source: Source,
  resolve: Resolve,
  request: typeof fetch = fetch,
): Promise<Result> {
  const { workspace, message, file } = source;
  if (
    !Number.isSafeInteger(message) ||
    message < 1 ||
    !workspace ||
    !/^[-\w]{1,256}$/.test(file)
  )
    return { state: "unavailable" };
  async function authorize(): Promise<
    null | { state: "connect" | "reconnect" } | { grant: Grant; href: string }
  > {
    const {
      data: { user },
      error,
    } = await client.auth.getUser();
    if (error || !user) return null;
    const row = await client
      .from("messages")
      .select("body")
      .eq("workspace_id", workspace)
      .eq("id", message)
      .eq("removed", false)
      .maybeSingle();
    if (row.error || !row.data) return null;
    const link = driveLinks(row.data.body).find((l) => l.id === file);
    if (!link) return null;
    const grant = await resolve(user.id, workspace);
    if (!grant) return { state: "connect" } as const;
    if (
      grant.kind !== "individual" ||
      grant.user !== user.id ||
      grant.workspace !== workspace ||
      !grant.connection
    )
      return null;
    if (
      !grant.accessToken ||
      !grant.scopes.includes(fileScope) ||
      !(grant.expiresAt > Date.now() + 5000)
    )
      return { state: "reconnect" } as const;
    return { grant, href: link.href };
  }
  try {
    const initial = await authorize();
    if (!initial) return { state: "unavailable" };
    if ("state" in initial) return initial;
    const url = new URL("https://www.googleapis.com/drive/v3/files/" + file);
    url.searchParams.set("fields", "id,name,mimeType,trashed");
    const headers = new Headers({
      Authorization: "Bearer " + initial.grant.accessToken,
    });
    const key = new URL(initial.href).searchParams.get("resourcekey");
    if (key) headers.set("X-Goog-Drive-Resource-Keys", file + "/" + key);
    const response = await request(url, {
      method: "GET",
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (response.status === 401) return { state: "reconnect" };
    if (response.status === 429 || response.status >= 500)
      return { state: "retry" };
    if (!response.ok) return { state: "unavailable" };
    const data = await response.json();
    if (
      data?.id !== file ||
      data.trashed !== false ||
      typeof data.name !== "string" ||
      typeof data.mimeType !== "string"
    )
      return { state: "unavailable" };
    // Recheck the original post and connection after the network round trip.
    const current = await authorize();
    if (
      !current ||
      "state" in current ||
      current.href !== initial.href ||
      current.grant.connection !== initial.grant.connection
    )
      return { state: "unavailable" };
    if (data.mimeType === "application/vnd.google-apps.shortcut")
      return { state: "shortcut" };
    return { state: "ready", name: data.name, mimeType: data.mimeType };
  } catch {
    return { state: "retry" };
  }
}
