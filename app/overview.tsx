import { useState, useEffect } from "react";
import type { Client, Directory } from "./api";
import { power } from "./model";
type Props = {
  client: Client;
  dir: Directory;
  visit: (page: string, id?: string) => void;
};
type Entry = {
  id: string;
  title: string;
  at_time: string | null;
  priority?: string;
};
type Digest = {
  unread: {
    id: string;
    name: string;
    direct: boolean;
    people: string[] | null;
  }[];
  tasks: Entry[];
  events: Entry[];
  announcements: { id: number; name: string; body: string }[];
};
const plain = (text: string) =>
  text.replace(/@\[(user|role):[\da-f-]+\]/g, "@mention");
export function Home({ client, dir, visit }: Props) {
  const [data, set] = useState<Digest | null>(null),
    [error, report] = useState(false),
    [retry, refresh] = useState(0);
  const w = dir.space.id;
  useEffect(() => {
    let live = true,
      revision = 0;
    async function load() {
      const n = ++revision;
      const result = await client.rpc("workspace_digest", { w });
      if (!live || revision !== n) return;
      report(!!result.error);
      set(result.error ? null : result.data);
    }
    const update = () => {
      if (!document.hidden) void load();
    };
    const timer = setInterval(update, 30000);
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const changed = () => {
      clearTimeout(debounce);
      debounce = setTimeout(update, 250);
    };
    const options = {
      event: "*" as const,
      schema: "public",
      filter: "workspace_id=eq." + w,
    };
    const sub = client
      .channel("home-" + crypto.randomUUID())
      .on("postgres_changes", { ...options, table: "messages" }, changed)
      .on("postgres_changes", { ...options, table: "channel_items" }, changed)
      .subscribe((s) => {
        if (s === "SUBSCRIBED") changed();
      });
    window.addEventListener("focus", update);
    window.addEventListener("nexus-access", update);
    document.addEventListener("visibilitychange", update);
    void load();
    return () => {
      live = false;
      clearInterval(timer);
      clearTimeout(debounce);
      void client.removeChannel(sub);
      window.removeEventListener("focus", update);
      window.removeEventListener("nexus-access", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [client, w, retry]);
  const teach = dir.me.roles.some(
      (r) => r.kind === "coach" || r.kind === "board",
    ),
    family = dir.me.roles.some((r) => r.kind === "parent");
  const links = family
    ? ["Calendar", "Members", "Resources"]
    : teach
      ? ["Tasks", "Calendar", "Messages"]
      : ["Messages", "Tasks", "Calendar"];
  if (power(dir.me) > 1) links.push("Administration");
  function agenda(items: Entry[], destination: string) {
    return items.map((item) => (
      <button
        key={item.id}
        className="quiet"
        onClick={() => visit(destination, item.id)}
      >
        <span>
          {item.title}
          <small>
            {item.priority && item.priority + " priority · "}
            {item.at_time
              ? new Date(item.at_time).toLocaleString()
              : "No deadline"}
          </small>
        </span>
      </button>
    ));
  }
  return (
    <article className="dashboard">
      <small>{dir.space.name}</small>
      <h1>Welcome, {dir.me.display_name}</h1>
      <div className="task-controls">
        {links.map((link) => (
          <button className="outline" key={link} onClick={() => visit(link)}>
            Open {link.toLowerCase()}
          </button>
        ))}
      </div>
      {error ? (
        <button onClick={() => refresh((n) => n + 1)}>
          Could not load Home. Retry
        </button>
      ) : !data ? (
        <p>Loading…</p>
      ) : (
        <div className="overview">
          <section>
            <h2>Unread conversations</h2>
            {data.unread.map((r) => (
              <button
                className="quiet"
                key={r.id}
                onClick={() => visit("Messages", r.id)}
              >
                {r.direct
                  ? r.people
                      ?.filter((id) => id !== dir.me.user_id)
                      .map(
                        (id) =>
                          dir.members.find((m) => m.user_id === id)
                            ?.display_name || "Former member",
                      )
                      .join(", ")
                  : r.name}
              </button>
            ))}
            {!data.unread.length && <p>No unread conversations.</p>}
          </section>
          <section>
            <h2>Latest announcements</h2>
            {data.announcements.map((a) => (
              <a key={a.id} href={"#message-" + a.id}>
                <small>{a.name}</small>
                {plain(a.body)}
              </a>
            ))}
            {!data.announcements.length && <p>No announcements yet.</p>}
          </section>
          <section>
            <h2>My open tasks</h2>
            {agenda(data.tasks, "Tasks")}
            {!data.tasks.length && <p>No open tasks.</p>}
          </section>
          <section>
            <h2>Upcoming events</h2>
            {agenda(data.events, "Calendar")}
            {!data.events.length && <p>No upcoming events.</p>}
          </section>
        </div>
      )}
    </article>
  );
}
type Result = {
  kind: string;
  target: string;
  summary: string;
  source: string;
  posted: string | null;
};
export function SearchView({
  client,
  dir,
  visit,
  initial,
}: { initial: string } & Props) {
  const [phrase, type] = useState(initial),
    [section, filter] = useState(initial ? "All" : "Saved"),
    [offset, page] = useState(0);
  const [results, list] = useState<Result[]>([]),
    [busy, wait] = useState(true),
    [error, report] = useState(false),
    [version, retry] = useState(0);
  const w = dir.space.id;
  const term = phrase.trim();
  const active = !!term || section === "Saved" || section === "Resources";
  useEffect(() => {
    if (!active) return;
    let live = true,
      n = 0;
    async function load() {
      const ticket = ++n;
      const response = await client.rpc("find_content", {
        w,
        phrase: term,
        section,
        skip_rows: offset,
      });
      if (live && ticket === n) {
        list(response.data ?? []);
        report(!!response.error);
        wait(false);
      }
    }
    const timer = setTimeout(load, 220);
    const invalidate = () => {
      list([]);
      wait(true);
      void load();
    };
    window.addEventListener("nexus-access", invalidate);
    window.addEventListener("focus", invalidate);
    return () => {
      live = false;
      clearTimeout(timer);
      window.removeEventListener("nexus-access", invalidate);
      window.removeEventListener("focus", invalidate);
    };
  }, [client, w, term, section, offset, active, version]);
  function reset(to = 0) {
    retry((v) => v + 1);
    page(to);
    wait(true);
    report(false);
    list([]);
  }
  const members =
    term && offset === 0 && ["All", "Members"].includes(section)
      ? dir.members.filter(
          (m) =>
            m.status === "active" &&
            [m.display_name, m.team, m.event_name].some((t) =>
              t?.toLowerCase().includes(term.toLowerCase()),
            ),
        )
      : [];
  return (
    <article className="dashboard">
      <h1>Search and saved</h1>
      <div className="resource-tools">
        <input
          type="search"
          aria-label="Search this workspace"
          placeholder="Search this workspace"
          maxLength={160}
          value={phrase}
          onChange={(e) => {
            type(e.target.value);
            reset();
          }}
        />
        <select
          aria-label="Search category"
          value={section}
          onChange={(e) => {
            filter(e.target.value);
            reset();
          }}
        >
          {[
            "All",
            "Messages",
            "Saved",
            "Channels",
            "Members",
            "Tasks",
            "Events",
            "Resources",
          ].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <p>
        Search Nexus content you can access. Resource results use shared
        references and exclude Google file contents.
      </p>
      {!active ? (
        <p>Enter a search term.</p>
      ) : error ? (
        <button onClick={() => reset(offset)}>Search failed. Retry</button>
      ) : busy ? (
        <p>Searching…</p>
      ) : (
        <div className="results">
          {members.map((m) => (
            <button
              key={m.user_id}
              className="quiet"
              onClick={() => visit("Members", m.user_id)}
            >
              Member · {m.display_name}
            </button>
          ))}
          {results.slice(0, 20).map((r) => {
            const content = (
              <span>
                <small>
                  {r.kind} · {r.source}
                  {r.posted
                    ? " · " + new Date(r.posted).toLocaleDateString()
                    : ""}
                </small>
                {plain(r.summary)}
              </span>
            );
            return r.kind === "Message" ? (
              <a key={r.target} href={"#message-" + r.target}>
                {content}
              </a>
            ) : (
              <button
                key={r.target}
                className="quiet"
                onClick={() =>
                  visit(
                    r.kind === "Events"
                      ? "Calendar"
                      : r.kind === "Tasks"
                        ? "Tasks"
                        : "Messages",
                    r.target,
                  )
                }
              >
                {content}
              </button>
            );
          })}
          {!results.length && !members.length && <p>No matching results.</p>}
          <div className="task-controls">
            {offset > 0 && (
              <button className="outline" onClick={() => reset(offset - 20)}>
                Previous results
              </button>
            )}
            {results.length > 20 && (
              <button className="outline" onClick={() => reset(offset + 20)}>
                Next results
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
