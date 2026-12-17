import {
  useCallback,
  useState,
  useEffect,
  useRef,
  type FormEvent,
} from "react";
import type { Client } from "./api";
import type { Room } from "./rooms";
import { dateKey, localInstant } from "./dates";
import { driveReference } from "./drive";
type Plan = {
  revision: number;
  deadline: string;
  venue: string;
  registration: string;
  travel: string;
  reference: string | null;
};
type Duty = {
  id: string;
  title: string;
  done: boolean;
  at_time: string | null;
  capacity: number | null;
  kind: string;
  event_responses: { response: string }[];
};
export function Tournament({
  room,
  client,
  choose,
}: {
  room: Room;
  client: Client;
  choose: (s: string) => void;
}) {
  const c = room.id;
  const [plan, set] = useState<Plan | null>(null),
    [items, list] = useState<Duty[]>([]),
    [busy, wait] = useState(false),
    [error, report] = useState(""),
    [edit, change] = useState<Plan | null | undefined>(undefined);
  const counter = useRef(0);
  const load = useCallback(async () => {
    const n = ++counter.current;
    const [info, agenda] = await Promise.all([
      client
        .from("tournament_plans")
        .select("*")
        .eq("conversation_id", c)
        .maybeSingle(),
      client
        .from("channel_items")
        .select("id,title,kind,done,at_time,capacity,event_responses(response)")
        .eq("conversation_id", c)
        .eq("done", false)
        .order("at_time")
        .limit(25),
    ]);
    if (n !== counter.current) return;
    if (info.error || agenda.error) {
      report("Unable to refresh tournament details.");
      set(null);
      list([]);
      return;
    }
    set(info.data);
    list(agenda.data ?? []);
  }, [client, c]);
  useEffect(() => {
    const refresh = () => void load();
    queueMicrotask(refresh);
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener("nexus-access", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("nexus-access", refresh);
    };
  }, [load]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget),
      cutoff = localInstant(String(data.get("deadline"))),
      raw = String(data.get("link")).trim(),
      ref = driveReference(raw);
    if (!cutoff || (raw && !ref)) {
      report("Check the deadline and Google Drive reference.");
      return;
    }
    wait(true);
    report("");
    const result = await client.rpc("save_tournament", {
      c,
      instructions: data.get("instructions"),
      trip: data.get("trip"),
      location_name: data.get("venue"),
      drive: ref?.href ?? null,
      cutoff,
      expected: edit?.revision ?? 0,
    });
    if (result.error)
      report("Could not save. Check permissions or reopen the latest plan.");
    else change(undefined);
    await load();
    wait(false);
  }
  const link = driveReference(plan?.reference ?? "");
  const date = edit ? new Date(edit.deadline) : null;
  return (
    <section className="channelBoard tournament">
      <h2>Tournament hub</h2>
      <p>
        {room.name} · {room.archived ? "Archived" : "Private team"}
      </p>
      {error && <p role="alert">{error}</p>}
      {plan ? (
        <>
          <h3>
            Registration closes {new Date(plan.deadline).toLocaleString()}
          </h3>
          <p>{plan.registration}</p>
          {plan.venue && <p>Venue · {plan.venue}</p>}
          {plan.travel && (
            <>
              <h3>Travel</h3>
              <p>{plan.travel}</p>
            </>
          )}
          {link && (
            <a href={link.href} rel="noopener noreferrer" target="_blank">
              Open tournament packet
            </a>
          )}
        </>
      ) : (
        <p>No registration plan yet.</p>
      )}
      {room.manager &&
        room.writable &&
        (edit === undefined ? (
          <button className="outline" onClick={() => change(plan)}>
            {plan ? "Edit tournament" : "Set up tournament"}
          </button>
        ) : (
          <form onSubmit={save}>
            <label>
              Registration deadline
              <input
                type="datetime-local"
                name="deadline"
                required
                defaultValue={
                  date
                    ? dateKey(date) + "T" + date.toTimeString().slice(0, 5)
                    : ""
                }
              />
            </label>
            <label>
              Registration instructions
              <textarea
                required
                name="instructions"
                maxLength={1200}
                defaultValue={edit?.registration}
              />
            </label>
            <label>
              Venue
              <input name="venue" maxLength={200} defaultValue={edit?.venue} />
            </label>
            <label>
              Travel coordination
              <textarea
                name="trip"
                maxLength={1200}
                defaultValue={edit?.travel}
              />
            </label>
            <label>
              Tournament packet in Drive
              <input
                name="link"
                type="url"
                maxLength={2048}
                defaultValue={edit?.reference ?? ""}
              />
            </label>
            <button disabled={busy}>Save tournament</button>
            <button
              type="button"
              className="quiet"
              onClick={() => change(undefined)}
            >
              Cancel
            </button>
          </form>
        ))}
      <h3>Preparation and sign-ups</h3>
      <p>
        Use Tasks for preparation and Events for volunteer shifts. Choose Going
        on a shift to reserve a place.
      </p>
      {items.map((i) => (
        <div className="item" key={i.id}>
          <button className="quiet" onClick={() => choose(i.kind)}>
            {i.title}
          </button>
          <small>
            {i.kind === "Events" ? "Event" : "Task"}
            {i.at_time ? " · " + new Date(i.at_time).toLocaleString() : ""}
            {i.capacity
              ? " · " +
                Math.max(
                  0,
                  i.capacity -
                    i.event_responses.filter((r) => r.response === "Going")
                      .length,
                ) +
                " spots left"
              : ""}
          </small>
        </div>
      ))}
      {items.length === 25 && (
        <small>First 25 items shown. Open Tasks or Events for more.</small>
      )}
      <div className="tools">
        {["Tasks", "Events", "Pins", "Messages", "Season"].map((s) => (
          <button
            className="outline"
            key={s}
            onClick={() =>
              choose(s === "Messages" ? "all" : s === "Pins" ? "pin" : s)
            }
          >
            {s}
          </button>
        ))}
      </div>
      <button
        className="quiet"
        onClick={() => {
          report("");
          void load();
        }}
      >
        Refresh tournament
      </button>
    </section>
  );
}
