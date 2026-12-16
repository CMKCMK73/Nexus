import { useState, useCallback, useEffect } from "react";
import type { Client, Directory } from "./api";
import type { Room } from "./rooms";
import { power } from "./model";
type Item = {
  id: string;
  title: string;
  author: string;
  at_time: string | null;
  done: boolean;
};
type Props = { room: Room; dir: Directory; client: Client };
function Board({ room, dir, client, kind }: { kind: string } & Props) {
  const [items, set] = useState<Item[]>([]),
    [error, report] = useState(false),
    [busy, wait] = useState(false),
    [limit, more] = useState(30);
  const tasks = kind === "Tasks";
  const load = useCallback(async () => {
    const res = await client
      .from("channel_items")
      .select("id,title,author,at_time,done")
      .eq("conversation_id", room.id)
      .eq("kind", kind)
      .order("at_time")
      .order("created_at")
      .limit(limit + 1);
    report(!!res.error);
    set(res.data || []);
  }, [client, room.id, limit, kind]);
  useEffect(() => {
    queueMicrotask(() => void load());
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);
    return () => clearInterval(timer);
  }, [load]);
  return (
    <section className="channelBoard">
      <h2>{kind}</h2>
      {room.writable && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget,
              data = new FormData(form),
              date = String(data.get("date"));
            wait(true);
            const result = await client.from("channel_items").insert({
              conversation_id: room.id,
              workspace_id: dir.space.id,
              author: dir.me.user_id,
              kind,
              title: String(data.get("title")).trim(),
              at_time: date ? new Date(date).toISOString() : null,
            });
            if (result.error) report(true);
            else {
              form.reset();
              await load();
            }
            wait(false);
          }}
        >
          <label>
            {tasks ? "Task" : "Event"} title
            <input name="title" maxLength={140} required />
          </label>
          <label>
            {tasks ? "Due date (optional)" : "Starts at"}
            <input type="datetime-local" name="date" required={!tasks} />
          </label>
          <button disabled={busy}>{tasks ? "Add task" : "Add event"}</button>
        </form>
      )}
      {error && <button onClick={load}>Request failed. Refresh</button>}
      {!items.length && !error && (
        <p>No {kind.toLowerCase()} in this conversation.</p>
      )}
      {items.slice(0, limit).map((item) => (
        <div className="item" key={item.id}>
          <label>
            {tasks && (
              <input
                type="checkbox"
                checked={item.done}
                disabled={
                  busy ||
                  !room.writable ||
                  (dir.me.user_id !== item.author && power(dir.me) < 2)
                }
                onChange={async (e) => {
                  wait(true);
                  const result = await client
                    .from("channel_items")
                    .update({ done: e.target.checked })
                    .eq("id", item.id)
                    .select("id")
                    .single();
                  if (result.error) report(true);
                  else await load();
                  wait(false);
                }}
              />
            )}{" "}
            {item.title}
          </label>
          <small>
            {item.at_time && new Date(item.at_time).toLocaleString()}
          </small>
        </div>
      ))}
      {items.length > limit && (
        <button onClick={() => more(limit + 30)}>Show more</button>
      )}
    </section>
  );
}
export function Views({
  room,
  dir,
  client,
  category,
  choose,
}: Props & { category: string; choose: (next: string) => void }) {
  const key = "tabs:" + dir.me.user_id + ":" + room.id;
  const [hidden, hide] = useState<string[]>(() =>
    JSON.parse(localStorage.getItem(key) || "[]"),
  );
  const tabs = [
    ["all", "Messages"],
    ["resources", "Resources"],
    ["Tasks", "Tasks"],
    ["Events", "Events"],
    ["pin", "Pins"],
    ["Members", "Members"],
  ];
  return (
    <>
      <div className="tabscroll" role="group" aria-label="Channel tabs">
        <select
          aria-label="Channel view"
          value={["mentions", "saved"].includes(category) ? "all" : category}
          onChange={(e) => choose(e.target.value)}
        >
          {tabs
            .filter(([id]) => !hidden.includes(id) || id === category)
            .map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          <option value="Customize">Configure tabs</option>
        </select>
        {tabs
          .filter(([id]) => !hidden.includes(id))
          .map(([id, label]) => (
            <button
              className="quiet"
              key={id}
              aria-pressed={category === id}
              onClick={() => choose(id)}
            >
              {label}
            </button>
          ))}
        <button
          className="quiet"
          aria-label="Configure tabs"
          onClick={() => choose("Customize")}
        >
          •••
        </button>
      </div>
      {category === "Customize" && (
        <section className="channelBoard">
          <h2>Visible tabs</h2>
          {tabs.slice(1).map(([id, label]) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={!hidden.includes(id)}
                onChange={(e) => {
                  const next = e.target.checked
                    ? hidden.filter((t) => t !== id)
                    : [...hidden, id];
                  hide(next);
                  localStorage.setItem(key, JSON.stringify(next));
                }}
              />
              {label}
            </label>
          ))}
        </section>
      )}
      {category === "Members" && (
        <section className="channelBoard">
          <h2>Members</h2>
          {dir.members
            .filter(
              (m) =>
                m.status === "active" &&
                (!room.private || room.people?.includes(m.user_id)),
            )
            .map((m) => (
              <p className="item" key={m.user_id}>
                {m.display_name}
              </p>
            ))}
        </section>
      )}
      {["Tasks", "Events"].includes(category) && (
        <Board key={category} {...{ room, dir, client }} kind={category} />
      )}
    </>
  );
}
