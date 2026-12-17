import { dailyDigest, retryRead } from "./digest";
import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type FormEvent,
} from "react";
import type { Client, Directory } from "./api";
const categories = [
  "Mention",
  "Direct message",
  "Reply",
  "Announcement",
  "Task assignment",
  "Task due",
  "Event reminder",
  "Channel activity",
];
type Settings = {
  categories: string[];
  quiet_start: string | null;
  quiet_end: string | null;
  snooze_until: string | null;
  seen_through: string | null;
};
type Data = {
  settings: Settings;
  as_of: string;
  items: {
    category: string;
    source: string;
    destination: string;
    target: string;
    happened: string;
    fresh: boolean;
    thread: number | null;
  }[];
};
import { quiet } from "./quiet";
export function useInbox(client: Client, w: string, visible: boolean) {
  const [data, set] = useState<Data | null>(null),
    [error, report] = useState(""),
    [paused, pause] = useState(false);
  const ticket = useRef(0);
  const load = useCallback(async () => {
    const n = ++ticket.current;
    const feed = await retryRead<Data>(
      () => client.rpc("notification_feed", { w }),
      () => ticket.current === n,
    );
    if (ticket.current !== n) return;
    if (!feed) {
      set(null);
      report("Notifications unavailable.");
      return;
    }
    report("");
    set(feed);
    pause(quiet(feed.settings, new Date()));
  }, [client, w]);
  useEffect(() => {
    const sync = () => void load();
    queueMicrotask(sync);
    const timer = setInterval(
      () => {
        if (!document.hidden) sync();
      },
      visible ? 30000 : 60000,
    );
    window.addEventListener("nexus-access", sync);
    window.addEventListener("focus", sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener("nexus-access", sync);
      window.removeEventListener("focus", sync);
    };
  }, [load, visible]);
  return {
    data,
    error,
    paused,
    load,
    badge: !paused && !!data?.items.some((item) => item.fresh),
  };
}

export function Notifications({
  client,
  dir,
  inbox,
  visit,
  thread,
}: {
  client: Client;
  dir: Directory;
  inbox: ReturnType<typeof useInbox>;
  visit: (page: string, id: string) => void;
  thread: (channel: string, root: number) => void;
}) {
  const { data, error, paused, load } = inbox;
  const [digest, group] = useState(false);
  const [message, report] = useState(""),
    [busy, wait] = useState(false);
  const p = data?.settings;
  async function save(changes: Partial<Settings>) {
    if (busy) return;
    report("");
    wait(true);
    const result = await client
      .from("inbox_preferences")
      .upsert(
        { workspace_id: dir.space.id, user_id: dir.me.user_id, ...changes },
        { onConflict: "workspace_id,user_id" },
      );
    if (result.error) report("Could not save preferences.");
    else {
      await load();
      report("Saved.");
    }
    wait(false);
  }
  function settings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const quiet_start = String(form.get("start") || "") || null,
      quiet_end = String(form.get("end") || "") || null;
    if (
      !!quiet_start !== !!quiet_end ||
      (quiet_start && quiet_start === quiet_end)
    ) {
      report("Choose two different quiet hours or clear both.");
      return;
    }
    void save({
      categories: form.getAll("category").map(String),
      quiet_start,
      quiet_end,
    });
  }
  const notice = (i: Data["items"][number]) => (
    <div className="item" key={i.category + i.source}>
      <button
        className="quiet"
        onClick={() =>
          i.thread ? thread(i.target, i.thread) : visit(i.destination, i.target)
        }
      >
        {i.fresh ? "New · " : ""}
        {i.category} · {new Date(i.happened).toLocaleString()}
      </button>
    </div>
  );
  const snoozing =
    !!p?.snooze_until && Date.parse(p.snooze_until) > Date.parse(data!.as_of);
  return (
    <article className="inbox">
      <h1>Notifications</h1>
      <p>
        The latest 50 updates from the past 30 days. Muted conversations are
        hidden. Opening an update takes you to its conversation, thread, task or
        event.
      </p>
      <button className="outline" disabled={busy} onClick={() => void load()}>
        Refresh notifications
      </button>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {data && p && (
        <>
          <details className="new-item">
            <summary>Notification preferences</summary>
            <form
              key={JSON.stringify([p.categories, p.quiet_start, p.quiet_end])}
              onSubmit={settings}
            >
              <fieldset>
                <legend>Show updates for</legend>
                {categories.map((c) => (
                  <label key={c} className="check">
                    <input
                      type="checkbox"
                      name="category"
                      value={c}
                      defaultChecked={p.categories.includes(c)}
                    />
                    {c}
                  </label>
                ))}
              </fieldset>
              <p>
                Quiet hours hide the navigation indicator on this device’s local
                clock. Reminders appear up to 24 hours before a deadline or
                event.
              </p>
              <label>
                Quiet from
                <input
                  name="start"
                  type="time"
                  defaultValue={p.quiet_start?.slice(0, 5)}
                />
              </label>
              <label>
                Quiet until
                <input
                  name="end"
                  type="time"
                  defaultValue={p.quiet_end?.slice(0, 5)}
                />
              </label>
              <button disabled={busy}>Save preferences</button>
            </form>
          </details>
          {paused && (
            <p>
              Navigation alerts paused
              {snoozing
                ? " until " + new Date(p.snooze_until!).toLocaleString()
                : " for quiet hours"}
              .
            </p>
          )}
          <button
            className="quiet"
            disabled={busy}
            onClick={() =>
              save({
                snooze_until: snoozing
                  ? null
                  : new Date(Date.now() + 3600000).toISOString(),
              })
            }
          >
            {snoozing ? "End snooze" : "Snooze for an hour"}
          </button>
          <button
            disabled={busy || !data.items.some((i) => i.fresh)}
            onClick={() => save({ seen_through: data.as_of })}
          >
            Mark all seen
          </button>
          {!data.items.length && <p>No recent notifications.</p>}
          {!!data.items.length && (
            <label className="check">
              <input
                type="checkbox"
                checked={digest}
                onChange={(e) => group(e.target.checked)}
              />
              Daily digest
            </label>
          )}
          {digest
            ? dailyDigest(data.items).map((day) => (
                <details className="item" key={day.label}>
                  <summary>
                    {day.label} · {day.entries.length} updates · {day.fresh} new
                  </summary>
                  <p>
                    {Array.from(
                      day.totals,
                      ([category, count]) => category + " (" + count + ")",
                    ).join(" · ")}
                  </p>
                  {day.entries.map(notice)}
                </details>
              ))
            : data.items.map(notice)}
        </>
      )}
    </article>
  );
}
