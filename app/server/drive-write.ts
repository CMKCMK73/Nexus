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
  const move = action === "move";
  const source = input.source;
  if (
    move &&
    (typeof folder !== "string" ||
      typeof source !== "string" ||
      !/^[-\w]{1,256}$/.test(folder) ||
      !/^[-\w]{1,256}$/.test(source) ||
      folder === source ||
      folder === file ||
      file === source)
  )
    return "invalid";
  const target = create ? folder : file;
  if (
    (!create && !move && action !== "rename") ||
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
  let destination = "";
  if (move) {
    const check = await request(
      base +
        "/" +
        folder +
        "?fields=id,name,trashed,mimeType,capabilities(canAddChildren)",
      options,
    );
    if (!check.ok) return check.status === 429 ? "busy" : "denied";
    const d = await check.json();
    if (
      d.id !== folder ||
      d.name !== input.destinationName ||
      d.trashed !== false ||
      d.mimeType !== "application/vnd.google-apps.folder" ||
      d.capabilities?.canAddChildren !== true
    )
      return "denied";
    destination = "&addParents=" + folder + "&removeParents=" + source;
  }
  if (target) {
    const check = await request(
      base +
        "/" +
        target +
        "?fields=id,name,parents,trashed,mimeType,capabilities(canRename,canAddChildren,canMoveItemWithinDrive)",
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
        : move
          ? meta.name !== name ||
            meta.parents?.length !== 1 ||
            meta.parents[0] !== source ||
            meta.capabilities?.canMoveItemWithinDrive !== true ||
            [
              "application/vnd.google-apps.folder",
              "application/vnd.google-apps.shortcut",
            ].includes(meta.mimeType)
          : meta.capabilities?.canRename !== true)
    )
      return "denied";
  }
  if ((await resolve(user, w))?.connection !== connection || !(await active()))
    return "reconnect";
  const body = move
    ? {}
    : create
      ? {
          name: name.trim(),
          mimeType: "application/vnd.google-apps." + kind,
          ...(target ? { parents: [target] } : {}),
        }
      : { name: name.trim() };
  const result = await request(
    base + (create ? "" : "/" + target) + "?fields=id" + destination,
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
