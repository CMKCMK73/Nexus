const kinds = {
  document: "Document",
  spreadsheets: "Spreadsheet",
  presentation: "Presentation",
  forms: "Form",
  file: "File",
  drive: "Folder",
};
export function driveReference(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port)
      return null;
    const path = url.pathname.match(
      /^\/(document|presentation|spreadsheets|forms|drive|file)\/(?:u\/\d+\/)?(d|folders)\/([\w-]+)(?:\/(edit|view|preview|viewform|present|copy))?\/?$/,
    );
    if (!path) return null;
    const type = path[1] as keyof typeof kinds;
    const folder = type === "drive";
    const host =
      folder || type === "file" ? "drive.google.com" : "docs.google.com";
    if (url.hostname !== host || folder !== (path[2] === "folders"))
      return null;
    const id = path[3];
    const target = new URL(
      "https://" + host + "/" + type + "/" + path[2] + "/" + id,
    );
    if (type === "file") target.pathname += "/view";
    if (type === "forms" && path[4] === "viewform")
      target.pathname += "/viewform";
    const key = url.searchParams.get("resourcekey");
    if (key && /^[\w-]+$/.test(key))
      target.searchParams.set("resourcekey", key);
    // Preserve explicit selections without forwarding tracking or action parameters.
    if (type === "spreadsheets") {
      const hash = new URLSearchParams(url.hash.slice(1));
      const gid = hash.get("gid") ?? url.searchParams.get("gid");
      const range = hash.get("range");
      if (gid && /^\d{1,16}$/.test(gid)) {
        target.hash =
          "gid=" +
          gid +
          (range && /^[A-Z0-9:]{1,30}$/.test(range) ? "&range=" + range : "");
      }
    }
    if (
      (type === "presentation" && /^#slide=id\.[\w.-]+$/.test(url.hash)) ||
      (type === "document" && /^#(?:heading|bookmark)=[\w.-]+$/.test(url.hash))
    )
      target.hash = url.hash;
    return { id, kind: kinds[type], href: target.href };
  } catch {
    return null;
  }
}
export function driveLinks(body: string) {
  const links = new Map<
    string,
    NonNullable<ReturnType<typeof driveReference>>
  >();
  for (const token of body.match(
    /https:\/\/(?:drive|docs)\.google\.com\/[^\s<>()\]"']+/gi,
  ) ?? []) {
    const link = driveReference(token.replace(/[.,;!]+$/, ""));
    if (link) links.set(link.href, link);
  }
  return Array.from(links.values());
}

export function referenceCaption(text: string) {
  const plain = text
    .replace(/\[([^\]]*)\]\(https?:\/\/[^)]+\)/gi, "$1")
    .replace(/https?:\/\/\S+|@\[(?:role|user):[\da-f-]+\]/gi, "")
    .replace(/[*_#>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > 120 ? plain.slice(0, 117) + "…" : plain;
}
