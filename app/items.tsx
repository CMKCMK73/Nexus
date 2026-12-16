import {
  useState,
  useCallback,
  useEffect,
  useRef,
  type FormEvent,
} from "react";
import type { Client, Directory } from "./api";
import type { Room } from "./rooms";
import { power } from "./model";
import { driveReference } from "./drive";

type Props = { room?: Room; dir: Directory; client: Client; kind: string };
type Item = {
  id: string;
  conversation_id: string;
  title: string;
  author: string;
  at_time: string | null;
  done: boolean;
  assignees: string[];
  stage: string;
  priority: string;
  revision: number;
  drive_url: string | null;
};
const stages = ["Open", "In progress", "Done"];
const priorities = ["Low", "Normal", "High", "Urgent"];
export function Board({ room, dir, client, kind }: Props) {
  const tasks = kind === "Tasks",
    w = dir.space.id,
    me = dir.me.user_id;
  const [items, list] = useState<Item[]>([]),
    [rooms, setRooms] = useState<Room[]>([]);
  const [target, choose] = useState(""),
    [error, report] = useState(""),
    [busy, wait] = useState(false);
  const [mode, view] = useState("List"),
    [filter, select] = useState("All"),
    [limit, more] = useState(40),
    [loaded, ready] = useState(false);
  const [now, tick] = useState(() => Date.now());
  const version = useRef(0);
  const invalidate = useCallback(() => {
    version.current += 1;
  }, []);
  const load = useCallback(async () => {
    const ticket = ++version.current;
    let query = client
      .from("channel_items")
      .select(
        "id,conversation_id,title,author,at_time,done,stage,priority,assignees,revision,drive_url",
      )
      .eq("workspace_id", w)
      .eq("kind", kind);
    if (room) query = query.eq("conversation_id", room.id);
    if (filter === "Assigned to me") query = query.contains("assignees", [me]);
    if (filter === "Created by me") query = query.eq("author", me);
    if (filter === "Overdue")
      query = query.eq("done", false).lt("at_time", new Date().toISOString());
    if (filter === "Unfinished") query = query.eq("done", false);
    const [rows, access] = await Promise.all([
      query
        .order("at_time")
        .order("id")
        .limit(limit + 1),
      room ? { data: [room], error: null } : client.rpc("rooms", { w }),
    ]);
    if (ticket !== version.current) return;
    tick(Date.now());
    list(rows.data ?? []);
    setRooms(access.data ?? []);
    ready(true);
    if (rows.error || access.error) report("Could not refresh this view.");
  }, [client, room, w, me, filter, kind, limit]);
  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(pending);
      pending = setTimeout(() => void load(), 90);
    };
    refresh();
    const feed = client
      .channel("items-" + crypto.randomUUID())
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "channel_items",
          filter: "workspace_id=eq." + w,
        },
        refresh,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") refresh();
      });
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 30000);
    window.addEventListener("nexus-access", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      invalidate();
      clearTimeout(pending);
      clearInterval(timer);
      window.removeEventListener("nexus-access", refresh);
      window.removeEventListener("focus", refresh);
      void client.removeChannel(feed);
    };
  }, [client, w, load, invalidate]);
  const eligible = rooms.filter((r) => r.writable);
  const selected = room ?? eligible.find((r) => r.id === target);
  const people = dir.members.filter(
    (m) =>
      m.status === "active" &&
      (!selected?.private || selected.people?.includes(m.user_id)),
  );
  const name = (id: string) =>
    dir.members.find((m) => m.user_id === id)?.display_name ?? "Former member";
  const label = (r: Room) =>
    r.direct
      ? r.people
          ?.filter((id) => id !== me)
          .map(name)
          .join(", ") || "Private conversation"
      : r.name;
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected?.writable || busy) return;
    const form = e.currentTarget,
      data = new FormData(form),
      date = String(data.get("date") ?? ""),
      raw = String(data.get("drive") ?? "").trim();
    const link = driveReference(raw);
    if (raw && !link) {
      report("Use a valid Google Drive, Docs, Sheets or Slides link.");
      return;
    }
    const title = String(data.get("title")).trim();
    if (!title) {
      report("Enter a title.");
      return;
    }
    wait(true);
    report("");
    const result = await client.from("channel_items").insert({
      workspace_id: w,
      conversation_id: selected.id,
      author: me,
      kind,
      title,
      at_time: date ? new Date(date).toISOString() : null,
      drive_url: link?.href ?? null,
      priority: data.get("priority") ?? "Normal",
      assignees: data.getAll("assignee"),
    });
    if (result.error)
      report("Could not save. Check the channel and selected members.");
    else {
      form.reset();
      select("All");
      await load();
    }
    wait(false);
  }
  async function move(item: Item, stage: string) {
    if (busy || item.stage === stage) return;
    wait(true);
    report("");
    const result = await client
      .from("channel_items")
      .update({ stage })
      .eq("id", item.id)
      .eq("revision", item.revision)
      .select("id")
      .single();
    if (result.error)
      report(
        "This item changed or access was removed. Review the latest version.",
      );
    await load();
    wait(false);
  }
  function card(item: Item) {
    const source = rooms.find((r) => r.id === item.conversation_id);
    if (!source) return null;
    const enabled =
      tasks &&
      source.writable &&
      (me === item.author || item.assignees.includes(me) || power(dir.me) >= 2);
    const link = driveReference(item.drive_url ?? "");
    return (
      <div
        key={item.id}
        className="item work-item"
        draggable={enabled && !busy}
        onDragStart={(e) =>
          e.dataTransfer.setData("application/x-nexus-task", item.id)
        }
      >
        {!room && <small>{label(source)}</small>}
        <label>
          {tasks && (
            <input
              type="checkbox"
              checked={item.done}
              disabled={!enabled || busy}
              onChange={(e) => move(item, e.target.checked ? "Done" : "Open")}
            />
          )}{" "}
          {item.title}
        </label>
        {tasks && (
          <small>
            {item.priority} priority ·{" "}
            {item.assignees.length
              ? item.assignees.map(name).join(", ")
              : "Unassigned"}
          </small>
        )}
        {item.at_time && (
          <small>
            {tasks && !item.done && Date.parse(item.at_time) < now
              ? "Overdue · "
              : ""}
            {new Date(item.at_time).toLocaleString()}
          </small>
        )}
        {link && (
          <a href={link.href} target="_blank" rel="noopener noreferrer">
            Open {link.kind} in Google
          </a>
        )}
        {tasks && (
          <select
            aria-label={"Status for " + item.title}
            disabled={!enabled || busy}
            value={item.stage}
            onChange={(e) => move(item, e.target.value)}
          >
            {stages.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        )}
      </div>
    );
  }
  const visible = items.slice(0, limit);
  return (
    <section className="channelBoard">
      {room ? <h2>{kind}</h2> : <h1>{kind}</h1>}
      {tasks && (
        <div className="task-controls">
          <select
            aria-label="Task layout"
            value={mode}
            onChange={(e) => view(e.target.value)}
          >
            <option>List</option>
            <option>Board</option>
          </select>
          <select
            aria-label="Task filter"
            value={filter}
            onChange={(e) => {
              list([]);
              ready(false);
              select(e.target.value);
            }}
          >
            {[
              "All",
              "Assigned to me",
              "Created by me",
              "Overdue",
              "Unfinished",
            ].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </div>
      )}
      {(room?.writable || (!room && eligible.length > 0)) && (
        <details open={!!room} className="new-item">
          <summary>{tasks ? "New task" : "New event"}</summary>
          <form onSubmit={add}>
            {!room && (
              <label>
                Conversation
                <select
                  value={target}
                  required
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Choose who can see this</option>
                  {eligible.map((r) => (
                    <option key={r.id} value={r.id}>
                      {label(r)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              {tasks ? "Task" : "Event"} title
              <input name="title" maxLength={140} required />
            </label>
            <label>
              {tasks ? "Due date (optional)" : "Starts at"}
              <input type="datetime-local" name="date" required={!tasks} />
            </label>
            {tasks && (
              <>
                <label>
                  Priority
                  <select name="priority" defaultValue="Normal">
                    {priorities.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
                {selected && (
                  <details key={selected.id}>
                    <summary>Assign members</summary>
                    {people.map((m) => (
                      <label key={m.user_id} className="check">
                        <input
                          type="checkbox"
                          name="assignee"
                          value={m.user_id}
                        />
                        {m.display_name}
                      </label>
                    ))}
                  </details>
                )}
              </>
            )}
            <label>
              Google Drive link (optional)
              <input type="url" name="drive" maxLength={2048} />
            </label>
            <button disabled={busy || !selected}>
              {tasks ? "Add task" : "Add event"}
            </button>
          </form>
        </details>
      )}
      {error && (
        <p aria-live="polite">
          {error}{" "}
          <button
            className="outline"
            onClick={() => {
              report("");
              void load();
            }}
          >
            Refresh
          </button>
        </p>
      )}
      {!loaded ? (
        <p>Loading…</p>
      ) : !visible.length && !error ? (
        <p>No matching {kind.toLowerCase()}.</p>
      ) : null}
      {mode === "Board" ? (
        <div className="task-grid">
          {stages.map((stage) => (
            <section
              key={stage}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const item = visible.find(
                  (i) =>
                    i.id === e.dataTransfer.getData("application/x-nexus-task"),
                );
                if (item) void move(item, stage);
              }}
            >
              <h3>{stage}</h3>
              {visible.filter((i) => i.stage === stage).map(card)}
            </section>
          ))}
        </div>
      ) : (
        visible.map(card)
      )}
      {items.length > limit && (
        <button onClick={() => more(limit + 40)}>Show more</button>
      )}
    </section>
  );
}
