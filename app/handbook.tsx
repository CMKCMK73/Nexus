import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type FormEvent,
} from "react";
import type { Client, Directory } from "./api";
import { power } from "./model";
import { driveReference } from "./drive";
type Row = {
  id: string;
  title: string;
  drive_url: string;
  position: number;
  section: string;
  retired: boolean;
  revision: number;
};
const sections = ["Getting started", "Policies", "Reference"];
export function Handbook({ client, dir }: { client: Client; dir: Directory }) {
  const admin = power(dir.me) > 1,
    w = dir.space.id;
  const [rows, list] = useState<Row[]>([]),
    [editing, edit] = useState<Row | null | undefined>(undefined),
    [error, report] = useState(""),
    [busy, wait] = useState(false),
    [query, filter] = useState(""),
    [loaded, ready] = useState(false);
  const ticket = useRef(0);
  const load = useCallback(async () => {
    const n = ++ticket.current;
    const result = await client
      .from("handbook")
      .select("*", { count: "exact" })
      .eq("workspace_id", w)
      .order("position")
      .order("title");
    if (n !== ticket.current) return;
    ready(true);
    list(result.data ?? []);
    if (result.error || result.count !== result.data.length)
      report("Could not load the complete handbook.");
  }, [client, w]);
  useEffect(() => {
    const sync = () => void load();
    queueMicrotask(sync);
    window.addEventListener("focus", sync);
    window.addEventListener("nexus-access", sync);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("nexus-access", sync);
    };
  }, [load]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget),
      ref = driveReference(String(data.get("drive")).trim());
    if (!ref) {
      report("Enter a supported Google Drive link.");
      return;
    }
    wait(true);
    report("");
    const result = await client.rpc("publish_reference", {
      w,
      entry: editing?.id ?? null,
      heading: data.get("title"),
      category: data.get("section"),
      drive: ref.href,
      ordering: Number(data.get("position")),
      hidden: data.has("retired"),
      expected: editing?.revision ?? 0,
    });
    if (result.error)
      report("Could not publish. Check access and reopen the latest version.");
    else edit(undefined);
    await load();
    wait(false);
  }
  const visible = rows.filter((r) =>
    r.title.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <article>
      <h1>Club handbook</h1>
      <p>
        Club documents open in Google Drive. Google controls who can open each
        file.
      </p>
      <label>
        Find a document
        <input
          type="search"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
      </label>
      <button
        className="quiet"
        onClick={() => {
          report("");
          void load();
        }}
      >
        Refresh handbook
      </button>
      {admin &&
        (editing === undefined ? (
          <button className="outline" onClick={() => edit(null)}>
            Add handbook link
          </button>
        ) : (
          <form className="new-item" onSubmit={save}>
            <p>
              All active members will see published titles and links. Sharing
              permissions in Google stay unchanged.
            </p>
            <label>
              Handbook title
              <input
                name="title"
                defaultValue={editing?.title}
                maxLength={120}
                required
              />
            </label>
            <label>
              Section
              <select name="section" defaultValue={editing?.section}>
                {sections.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              Drive URL
              <input
                name="drive"
                type="url"
                defaultValue={editing?.drive_url}
                required
                maxLength={2048}
              />
            </label>
            <label>
              Display order
              <input
                type="number"
                name="position"
                defaultValue={editing?.position ?? 10}
                min={0}
                max={999}
                required
              />
            </label>
            {editing && (
              <label className="check">
                <input
                  type="checkbox"
                  name="retired"
                  defaultChecked={editing.retired}
                />
                Retire from handbook
              </label>
            )}
            <button disabled={busy}>Save handbook link</button>
            <button
              type="button"
              className="quiet"
              onClick={() => edit(undefined)}
            >
              Cancel
            </button>
          </form>
        ))}
      {error && <p role="alert">{error}</p>}
      {loaded && !error && !visible.length && <p>No documents to show.</p>}
      {[...sections, "Retired"].map((section) => {
        const items = visible.filter((r) =>
          r.retired ? section === "Retired" : r.section === section,
        );
        return items.length ? (
          <section key={section}>
            <h2>{section}</h2>
            {items.map((r) => {
              const ref = driveReference(r.drive_url);
              return (
                <div className="item" key={r.id}>
                  {ref ? (
                    <a
                      href={ref.href}
                      style={{ overflowWrap: "anywhere" }}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {r.title}
                    </a>
                  ) : (
                    <span>Invalid reference</span>
                  )}
                  {admin && editing === undefined && (
                    <button
                      className="quiet"
                      aria-label={"Edit " + r.title}
                      onClick={() => {
                        edit(r);
                        window.scrollTo(0, 0);
                      }}
                    >
                      Edit
                    </button>
                  )}
                </div>
              );
            })}
          </section>
        ) : null;
      })}
    </article>
  );
}
