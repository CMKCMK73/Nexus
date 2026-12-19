import { drivePreview, personalLink } from "./drive";
import { useState, useEffect } from "react";
import type { Client } from "./api";
export async function driveRequest(
  client: Client,
  w: string,
  action: string,
  extra: Record<string, unknown> = {},
) {
  const {
    data: { session },
  } = await client.auth.getSession();
  if (!session) throw Error("Sign in required");
  const response = await fetch("/api/drive", {
    method: "POST",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({ ...extra, w, action }),
    signal: AbortSignal.timeout(16000),
  });
  if (!response.ok) throw Error("Drive unavailable");
  return response.json() as Promise<{
    state: string;
    url?: string;
    name?: string;
    mimeType?: string;
    files?: Entry[];
    cursor?: string;
    connection?: string;
    writable?: boolean;
  }>;
}
type Props = { client: Client; w: string };
export function Connection({
  client,
  w,
  change,
}: { change: (connected: boolean) => void } & Props) {
  const [state, set] = useState("disabled"),
    [note, report] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    let live = true;
    async function init() {
      const config = await fetch("/api/drive", { cache: "no-store" });
      if (!config.ok || (await config.json()).state !== "enabled") return;
      const result = await driveRequest(client, w, "status");
      if (live) {
        set(result.state);
        change(result.state === "connected");
      }
    }
    void init().catch(() => {
      if (live)
        report("Drive connection unavailable. You can still open links.");
    });
    return () => {
      live = false;
    };
  }, [client, w, change]);
  async function toggle() {
    const active = state === "connected";
    if (
      active &&
      !confirm(
        "Disconnect Google Drive? Google may also revoke this app’s permission in other workspaces. Your files will stay in Drive.",
      )
    )
      return;
    wait(true);
    report("");
    try {
      const result = await driveRequest(
        client,
        w,
        active ? "disconnect" : "start",
      );
      if (active) {
        if (!["disconnected", "local-only"].includes(result.state))
          throw Error();
        change(false);
        set("connect");
        report(
          result.state === "local-only"
            ? "Disconnected from Nexus. Remove the remaining access in your Google Account settings."
            : "Drive disconnected.",
        );
      } else {
        const url = new URL(result.url ?? "");
        const nonce = url.searchParams.get("state");
        if (url.origin !== "https://accounts.google.com" || !nonce)
          throw Error();
        sessionStorage.setItem(
          "nexus-drive-pending",
          JSON.stringify({ w, nonce }),
        );
        location.assign(url.href);
      }
    } catch {
      report(
        "Drive could not update your connection. Wait a moment and retry.",
      );
    } finally {
      wait(false);
    }
  }
  if (state === "disabled" && !note) return null;
  return (
    <section aria-label="Personal Google Drive">
      {state !== "disabled" && (
        <>
          <p>
            {state === "connected"
              ? "Personal Drive connected. Google controls which file details are available."
              : "Optional access to files you choose with Google. Connecting does not change sharing."}
          </p>
          <button disabled={busy} className="outline" onClick={toggle}>
            {state === "connected"
              ? "Disconnect Drive"
              : "Connect Google Drive"}
          </button>
        </>
      )}
      {note && <p aria-live="polite">{note}</p>}
    </section>
  );
}
export function FileDetails({
  client,
  w,
  file,
  message,
}: Props & { file: string; message: number }) {
  const [detail, show] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    if (!detail) return;
    const clear = () => show("");
    const timer = setTimeout(clear, 30000);
    window.addEventListener("nexus-access", clear);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("nexus-access", clear);
    };
  }, [detail]);
  async function lookup() {
    wait(true);
    show("");
    try {
      const result = await driveRequest(client, w, "metadata", {
        file,
        message,
      });
      show(
        result.state === "ready" && result.name
          ? result.name + " · " + result.mimeType
          : result.state === "reconnect" || result.state === "connect"
            ? "Reconnect Drive to view details."
            : "Details unavailable. Try opening the link in Google.",
      );
    } catch {
      show("Google is unavailable. Try again later.");
    } finally {
      wait(false);
    }
  }
  return (
    <div>
      <button className="outline" disabled={busy} onClick={lookup}>
        Check file details
      </button>
      <p aria-live="polite">{detail}</p>
    </div>
  );
}

type Entry = {
  id: string;
  name: string;
  folder: boolean;
  mimeType?: string;
  canMove?: boolean;
  download?: string;
  pdf?: boolean;
  canRename?: boolean;
  canAdd?: boolean;
};
export function DriveBrowser({
  client,
  w,
  pick,
}: Props & { pick?: (href: string) => void }) {
  const [page, set] = useState<{
    connection?: string;
    writable: boolean;
    path: Entry[];
    files: Entry[];
    term: string;
    cursor: string;
  } | null>(null);
  const [term, search] = useState("");
  const [busy, wait] = useState(false);
  const [note, report] = useState("");
  const [editing, edit] = useState<Entry | "new" | null>(null);
  const [moving, move] = useState<{ item: Entry; source: string } | null>(null);
  const destination = page?.path.at(-1);
  async function finishMove() {
    if (!moving || !page?.writable || !destination?.canAdd || busy) return;
    if (
      !confirm(
        "Move “" +
          moving.item.name +
          "” to “" +
          destination.name +
          "”? People may gain or lose access through folder permissions.",
      )
    )
      return;
    wait(true);
    let state = "unknown";
    try {
      state = (
        await driveRequest(client, w, "move", {
          name: moving.item.name,
          file: moving.item.id,
          source: moving.source,
          connection: page.connection,
          folder: destination.id,
          destinationName: destination.name,
        })
      ).state;
    } catch {
      /* Never repeat a possibly completed move. */
    }
    move(null);
    if (state === "saved") {
      await load(page.path, "", "", true);
      return;
    }
    wait(false);
    set(null);
    report(
      state === "unknown"
        ? "Move unconfirmed. Check Drive before retrying."
        : "Could not move. Reopen Drive and check the folders and permissions.",
    );
  }
  async function save(form: HTMLFormElement) {
    if (!editing || !page || busy) return;
    const values = new FormData(form);
    wait(true);
    report("");
    let state = "unknown";
    try {
      state = (
        await driveRequest(client, w, editing === "new" ? "create" : "rename", {
          name: values.get("name"),
          kind: values.get("kind"),
          connection: page.connection,
          folder: page.path.at(-1)?.id,
          file: editing === "new" ? undefined : editing.id,
        })
      ).state;
    } catch {
      /* A timeout can follow a successful write. Never retry automatically. */
    }
    if (state === "saved") {
      await load(page.path, "", "", true);
      return;
    }
    wait(false);
    if (state === "reconnect") {
      set(null);
      edit(null);
    }
    report(
      state === "busy"
        ? "Google is busy. Wait before retrying."
        : state === "reconnect"
          ? "Drive connection changed. Reopen your files."
          : state === "unknown"
            ? "Could not confirm the change. Check Google Drive before retrying."
            : "Change declined. Check the name and your Drive permissions.",
    );
  }
  async function load(path: Entry[], query = "", cursor = "", saved = false) {
    edit(null);
    wait(true);
    report("");
    try {
      const result = await driveRequest(client, w, "browse", {
        folder: path.at(-1)?.id,
        term: query,
        cursor,
      });
      if (
        result.state !== "ready" ||
        !result.files ||
        ((moving || cursor || path.length) &&
          result.connection !== page?.connection)
      ) {
        move(null);
        set(null);
        report(
          result.state === "busy"
            ? "Google is busy. Wait a minute before trying again."
            : result.state === "reconnect"
              ? "Reconnect your Drive account to continue."
              : "Drive unavailable. Try again later.",
        );
        return;
      }
      if (!result.writable) move(null);
      search(query);
      if (saved) report("Saved in Google Drive.");
      set({
        connection: result.connection,
        writable: !pick && !!result.writable && !!result.connection,
        path,
        term: query,
        cursor: result.cursor ?? "",
        files: cursor
          ? [...(page?.files ?? []), ...result.files]
          : result.files,
      });
    } catch {
      move(null);
      set(null);
      report(
        saved
          ? "Saved. Refresh Drive to see changes."
          : "Drive unavailable. Try again later.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <section
      aria-label="Browse personal Drive"
      style={{ overflowWrap: "anywhere" }}
    >
      <p>
        Only files authorized for Nexus appear here. A folder may have more
        items in Google Drive.
      </p>
      <div className="tools">
        <button disabled={busy} onClick={() => load([])}>
          All authorized files
        </button>
        {page?.path.map((folder, i) => (
          <button
            className="outline"
            disabled={busy}
            key={folder.id}
            onClick={() => load(page.path.slice(0, i + 1))}
          >
            {folder.name}
          </button>
        ))}
      </div>
      {page && (
        <>
          <form
            className="tools"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void load(page.path, term.trim());
            }}
          >
            <input
              type="search"
              aria-label="Drive filename starts with"
              placeholder="Filename starts with"
              maxLength={100}
              value={term}
              disabled={busy}
              onChange={(e) => search(e.target.value)}
            />
            <button disabled={busy}>Search Drive</button>
          </form>
          {moving && (
            <div className="tools">
              <p>
                Choose a destination folder for {moving.item.name}. Use All
                authorized files to browse other folders.
              </p>
              {destination?.canAdd && destination.id !== moving.source && (
                <button disabled={busy} onClick={finishMove}>
                  Move here
                </button>
              )}
              <button disabled={busy} onClick={() => move(null)}>
                Cancel move
              </button>
            </div>
          )}
          {!moving &&
            page.writable &&
            (!page.path.length || page.path.at(-1)?.canAdd) &&
            !editing && (
              <button disabled={busy} onClick={() => edit("new")}>
                New in Drive
              </button>
            )}
          {editing && (
            <form
              className="tools"
              onSubmit={(e) => {
                e.preventDefault();
                void save(e.currentTarget);
              }}
            >
              {editing === "new" ? (
                <>
                  <p>
                    Create in {page.path.at(-1)?.name ?? "My Drive"}. Files can
                    inherit folder access.
                  </p>
                  <select
                    aria-label="Drive item type"
                    name="kind"
                    disabled={busy}
                  >
                    <option value="document">Google Doc</option>
                    <option value="spreadsheet">Google Sheet</option>
                    <option value="presentation">Google Slides</option>
                    <option value="folder">Folder</option>
                  </select>
                </>
              ) : (
                <p>Rename {editing.name} for everyone with access</p>
              )}
              <input
                required
                aria-label="Drive item name"
                name="name"
                maxLength={200}
                defaultValue={editing === "new" ? "" : editing.name}
                disabled={busy}
              />
              <button disabled={busy}>
                {editing === "new" ? "Create in Drive" : "Save name"}
              </button>
              <button type="button" disabled={busy} onClick={() => edit(null)}>
                Cancel
              </button>
            </form>
          )}
          <ul>
            {page.files.map((item) => (
              <li key={item.id}>
                {item.folder ? (
                  <button
                    className="outline"
                    disabled={busy}
                    onClick={() => load([...page.path, item])}
                  >
                    {item.name}
                  </button>
                ) : (
                  <a
                    href={personalLink(item.id, false, item.mimeType)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {item.name} ↗
                  </a>
                )}
                {pick ? (
                  <button
                    type="button"
                    className="outline"
                    disabled={busy}
                    aria-label={"Attach " + item.name}
                    onClick={() =>
                      pick(personalLink(item.id, item.folder, item.mimeType))
                    }
                  >
                    Attach
                  </button>
                ) : (
                  <DriveActions
                    href={personalLink(item.id, item.folder, item.mimeType)}
                    label={item.name}
                  />
                )}
                {!pick && item.download && (
                  <a
                    href={item.download}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {item.pdf ? "Download PDF" : "Download"}
                  </a>
                )}
                {!editing &&
                  !moving &&
                  page.writable &&
                  destination &&
                  item.canMove && (
                    <button
                      disabled={busy}
                      aria-label={"Move " + item.name}
                      onClick={() => move({ item, source: destination.id })}
                    >
                      Move
                    </button>
                  )}
                {!moving && page.writable && item.canRename && !editing && (
                  <button
                    className="outline"
                    disabled={busy}
                    aria-label={"Rename " + item.name}
                    onClick={() => edit(item)}
                  >
                    Rename
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!page.files.length && !page.cursor && (
            <p>No authorized files found here.</p>
          )}
          {page.cursor && (
            <button
              disabled={busy}
              onClick={() => load(page.path, page.term, page.cursor)}
            >
              More Drive files
            </button>
          )}
        </>
      )}
      <p role="status">{busy ? "Loading Drive…" : note}</p>
    </section>
  );
}

export function DriveActions({ href, label }: { href: string; label: string }) {
  const [open, show] = useState(false);
  const [notice, set] = useState("");
  const preview = drivePreview(href);
  return (
    <>
      <div className="tools">
        {preview && (
          <button
            type="button"
            className="outline"
            aria-expanded={open}
            aria-label={(open ? "Close preview of " : "Preview ") + label}
            onClick={() => show(!open)}
          >
            {open ? "Close preview" : "Preview with Google"}
          </button>
        )}
        <button
          type="button"
          className="outline"
          aria-label={"Copy link to " + label}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(href);
              set("Link copied. Google sharing settings are unchanged.");
            } catch {
              set("Copy this link manually");
            }
          }}
        >
          Copy link
        </button>
      </div>
      {notice && (
        <p role="status">
          {notice}
          {notice === "Copy this link manually" && (
            <input
              aria-label="Drive link"
              readOnly
              value={href}
              onFocus={(e) => e.target.select()}
            />
          )}
        </p>
      )}
      {open && preview && (
        <div>
          <p>
            Google uses the account signed in to this browser. If the preview is
            unavailable,{" "}
            <a href={href} target="_blank" rel="noopener noreferrer">
              open in Google
            </a>
            .
          </p>
          <iframe
            title={"Google preview of " + label}
            src={preview}
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin"
            style={{ width: "100%", height: "min(60vh,540px)", border: 0 }}
          />
        </div>
      )}
    </>
  );
}
