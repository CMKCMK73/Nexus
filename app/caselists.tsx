import {
  useState,
  useCallback,
  useEffect,
  useRef,
  type FormEvent,
} from "react";
import type { Client, Directory } from "./api";
import type { Room } from "./rooms";
import { driveReference } from "./drive";
export function Caselists({
  client,
  dir,
  room,
  discuss,
}: {
  client: Client;
  dir: Directory;
  room: Room;
  discuss: (channel: string, id: number) => void;
}) {
  const [rows, list] = useState<{ id: number; body: string }[]>([]),
    [busy, wait] = useState(false),
    [error, report] = useState(""),
    [limit, more] = useState(10),
    [open, show] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const n = ++seq.current;
    const result = await client
      .from("messages")
      .select("id,body")
      .eq("conversation_id", room.id)
      .eq("removed", false)
      .is("parent_id", null)
      .like("body", "Caselist · %")
      .order("id", { ascending: false })
      .limit(limit + 1);
    if (seq.current !== n) return;
    if (result.error) report("Could not load team caselists.");
    list(result.data ?? []);
  }, [client, room.id, limit]);
  useEffect(() => {
    if (!open) return;
    const sync = () => void load();
    queueMicrotask(sync);
    window.addEventListener("nexus-access", sync);
    window.addEventListener("focus", sync);
    const timer = setInterval(() => {
      if (!document.hidden) sync();
    }, 30000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", sync);
      window.removeEventListener("nexus-access", sync);
    };
  }, [open, load]);
  const pending = useRef({ body: "", token: "" });
  async function post(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      data = new FormData(form),
      title = String(data.get("title")).trim(),
      link = driveReference(String(data.get("sheet")).trim());
    if (!title || title.includes("@[") || link?.kind !== "Spreadsheet") {
      report("Use a title without mentions and a valid Google Sheets link.");
      return;
    }
    const content = "Caselist · " + title + "\n" + link.href;
    if (content !== pending.current.body)
      pending.current = { body: content, token: crypto.randomUUID() };
    wait(true);
    report("");
    const result = await client.rpc("post_message", {
      w: dir.space.id,
      c: room.id,
      token: pending.current.token,
      content,
    });
    if (result.error)
      report("Could not post this caselist. Check channel access.");
    else {
      pending.current.body = "";
      form.reset();
      await load();
    }
    wait(false);
  }
  return (
    <details className="new-item" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>Team caselists</summary>
      <p>
        Share a Google Sheet in this team’s chat. Google controls file access.
        Changes to the sheet stay in Google.
      </p>
      {room.writable && (
        <form onSubmit={post}>
          <label>
            Caselist title
            <input name="title" maxLength={100} required />
          </label>
          <label>
            Google Sheets link
            <input name="sheet" type="url" maxLength={2048} required />
          </label>
          <button disabled={busy}>Post caselist to team</button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        className="quiet"
        onClick={() => {
          report("");
          void load();
        }}
      >
        Refresh caselists
      </button>
      {rows.slice(0, limit).map((r) => {
        const [title, url] = r.body.split("\n"),
          link = driveReference(url ?? "");
        return link?.kind === "Spreadsheet" ? (
          <div key={r.id} className="item">
            <a href={link.href} target="_blank" rel="noopener noreferrer">
              {title.slice(11)}
            </a>{" "}
            <button className="quiet" onClick={() => discuss(room.id, r.id)}>
              Discuss caselist
            </button>
          </div>
        ) : null;
      })}
      {rows.length > limit && (
        <button onClick={() => more(limit + 10)}>Older caselists</button>
      )}
    </details>
  );
}
