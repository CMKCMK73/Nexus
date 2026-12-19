import { fileScope, type Resolve } from "./viewer.ts";
const types = ["document", "spreadsheet", "presentation", "folder"];
export async function writeDrive(
  user: string,
  w: string,
  input: Record<string, unknown>,
  resolve: Resolve,
  active: () => Promise<boolean>,
  request: typeof fetch = fetch,
) {
  const { action, connection, file, folder = "", kind, name } = input;
  const create = action === "create";
  const target = create ? folder : file;
  if (
    (!create && action !== "rename") ||
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 200 ||
    Array.from(name).some((c) => c.charCodeAt(0) < 32) ||
    typeof target !== "string" ||
    (!create && !target) ||
    !/^[-\w]{0,256}$/.test(target) ||
    (create && (typeof kind !== "string" || !types.includes(kind)))
  )
    return "invalid";
  const grant = await resolve(user, w);
  if (
    !grant ||
    grant.kind !== "individual" ||
    grant.user !== user ||
    grant.workspace !== w ||
    !grant.connection ||
    grant.connection !== connection ||
    !grant.accessToken ||
    !grant.scopes.includes(fileScope) ||
    !(grant.expiresAt > Date.now() + 15000)
  )
    return "reconnect";
  const base = "https://www.googleapis.com/drive/v3/files";
  const options: RequestInit = {
    headers: {
      Authorization: "Bearer " + grant.accessToken,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(11000),
  };
  if (target) {
    const check = await request(
      base +
        "/" +
        target +
        "?fields=id,trashed,mimeType,capabilities(canRename,canAddChildren)",
      options,
    );
    if (!check.ok) return check.status === 429 ? "busy" : "denied";
    const meta = await check.json();
    if (
      meta.id !== target ||
      meta.trashed !== false ||
      (create
        ? meta.mimeType !== "application/vnd.google-apps.folder" ||
          meta.capabilities?.canAddChildren !== true
        : meta.capabilities?.canRename !== true)
    )
      return "denied";
  }
  if ((await resolve(user, w))?.connection !== connection || !(await active()))
    return "reconnect";
  const body = create
    ? {
        name: name.trim(),
        mimeType: "application/vnd.google-apps." + kind,
        ...(target ? { parents: [target] } : {}),
      }
    : { name: name.trim() };
  const result = await request(
    base + (create ? "" : "/" + target) + "?fields=id",
    {
      ...options,
      method: create ? "POST" : "PATCH",
      body: JSON.stringify(body),
    },
  );
  return result.ok
    ? "saved"
    : result.status === 429
      ? "busy"
      : result.status >= 500
        ? "unknown"
        : "denied";
}
