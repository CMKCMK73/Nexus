import { fileScope, type Resolve } from "./viewer.ts";

export async function browse(
  user: string,
  w: string,
  input: { folder?: unknown; cursor?: unknown; term?: unknown },
  resolve: Resolve,
  active: () => Promise<boolean>,
  request: typeof fetch = fetch,
) {
  const { folder = "", cursor = "", term = "" } = input;
  if (
    typeof folder !== "string" ||
    !/^[-\w]{0,256}$/.test(folder) ||
    typeof cursor !== "string" ||
    cursor.length > 4096 ||
    typeof term !== "string" ||
    term.length > 100 ||
    Array.from(term).some((c) => c.charCodeAt(0) < 32)
  )
    return { state: "invalid" };
  const grant = await resolve(user, w);
  const valid = (g: typeof grant) =>
    g?.kind === "individual" &&
    g.workspace === w &&
    g.user === user &&
    g.connection &&
    g.accessToken &&
    g.scopes.includes(fileScope) &&
    g.expiresAt > Date.now() + 5000;
  if (!grant || !valid(grant)) return { state: "reconnect" };
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  const q = ["trashed = false"];
  if (folder) q.push("'" + folder + "' in parents");
  if (term)
    q.push(
      "name contains '" +
        term.replaceAll("\\", "\\\\").replaceAll("'", "\\'") +
        "'",
    );
  url.search = new URLSearchParams({
    q: q.join(" and "),
    spaces: "drive",
    fields:
      "nextPageToken,incompleteSearch,files(id,name,mimeType,webContentLink,exportLinks,capabilities(canRename,canAddChildren,canDownload,canMoveItemWithinDrive))",
    orderBy: "folder,name_natural",
    pageSize: "25",
    ...(cursor ? { pageToken: cursor } : {}),
  }).toString();
  const response = await request(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: { Authorization: "Bearer " + grant.accessToken },
  });
  if (!response.ok)
    return {
      state:
        response.status === 401
          ? "reconnect"
          : response.status === 429
            ? "busy"
            : "unavailable",
    };
  const result = await response.json();
  if (!Array.isArray(result.files) || result.incompleteSearch)
    return { state: "unavailable" };
  const files = result.files.map((f: Record<string, unknown>) => {
    if (
      typeof f.id !== "string" ||
      !/^[-\w]{1,256}$/.test(f.id) ||
      typeof f.name !== "string" ||
      typeof f.mimeType !== "string"
    )
      throw Error("Invalid Drive item");
    const caps = f.capabilities as
      { canDownload?: boolean; canMoveItemWithinDrive?: boolean } | undefined;
    const pdf = (f.exportLinks as Record<string, unknown> | undefined)?.[
      "application/pdf"
    ];
    const link = pdf ?? f.webContentLink;
    const download =
      caps?.canDownload === true &&
      typeof link === "string" &&
      /^https:\/\/(docs\.google\.com|drive\.google\.com|drive\.usercontent\.google\.com)\//.test(
        link,
      )
        ? { download: link, pdf: !!pdf }
        : {};
    return {
      ...download,
      ...(caps?.canMoveItemWithinDrive === true &&
      ![
        "application/vnd.google-apps.folder",
        "application/vnd.google-apps.shortcut",
      ].includes(f.mimeType)
        ? { canMove: true }
        : {}),
      id: f.id,
      mimeType: f.mimeType,
      canRename:
        (f.capabilities as { canRename?: boolean } | undefined)?.canRename ===
        true,
      canAdd:
        (f.capabilities as { canAddChildren?: boolean } | undefined)
          ?.canAddChildren === true,
      name: f.name,
      folder: f.mimeType === "application/vnd.google-apps.folder",
    };
  });
  const current = await resolve(user, w);
  if (
    !valid(current) ||
    current?.connection !== grant.connection ||
    !(await active())
  )
    return { state: "reconnect" };
  return {
    state: "ready",
    connection: grant.connection,
    files,
    cursor:
      typeof result.nextPageToken === "string" ? result.nextPageToken : "",
  };
}
