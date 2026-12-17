import { Caselists } from "./caselists";
import { CalendarLinks } from "./calendar-links";
import { Dependencies } from "./dependencies";
import { Steps, StepFields, taskDetails } from "./steps";
import { Comments } from "./item-thread";
import { Attendance } from "./attendance";
import {
  useState,
  useCallback,
  useEffect,
  useRef,
  type FormEvent,
} from "react";
import type { Client, Directory } from "./api";
import type { Room } from "./rooms";
import { CalendarControls } from "./period";
import { dateKey, period, localInstant, occurrences, type Span } from "./dates";
import { power } from "./model";
import { driveReference } from "./drive";

type Props = {
  research?: boolean;
  focus?: string;
  discuss: (channel: string, id: number) => void;
  room?: Room;
  dir: Directory;
  client: Client;
  kind: string;
};
type Item = {
  id: string;
  conversation_id: string | null;
  prerequisites: string[];
  steps: string[];
  labels: string[];
  completed_steps: number[];
  discussion_id: number | null;
  capacity: number | null;
  event_responses: { person: string; response: string }[];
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
export function Board({
  room,
  dir,
  client,
  kind,
  focus,
  discuss,
  research = false,
}: Props) {
  const tasks = kind === "Tasks",
    w = dir.space.id,
    me = dir.me.user_id;
  const [items, list] = useState<Item[]>([]),
    [rooms, setRooms] = useState<Room[]>([]);
  const [cadence, repeat] = useState("Once");
  const [target, choose] = useState(""),
    [error, report] = useState(""),
    [busy, wait] = useState(false);
  const [mode, view] = useState("List"),
    [filter, select] = useState("All"),
    [limit, more] = useState(40),
    [loaded, ready] = useState(false);
  const [now, tick] = useState(() => Date.now());
  const [span, setSpan] = useState<Span>("Month");
  const [date, setDate] = useState(() => new Date());
  const [targetId, pick] = useState(focus);
  const dated = !targetId && ((!tasks && !room) || mode === "Calendar");
  function changeDate(day: Date, next: Span) {
    list([]);
    ready(false);
    setDate(new Date(day));
    setSpan(next);
    more(40);
  }
  const version = useRef(0);
  const invalidate = useCallback(() => {
    version.current += 1;
  }, []);
  const load = useCallback(async () => {
    const ticket = ++version.current;
    let query = client
      .from("channel_items")
      .select(
        "id,conversation_id,title,author,at_time,done,stage,priority,assignees,revision,drive_url,prerequisites,steps,labels,completed_steps,discussion_id,capacity,event_responses(person,response)",
      )
      .eq("workspace_id", w)
      .eq("kind", kind);
    if (research) query = query.contains("labels", ["Research"]);
    if (targetId) query = query.eq("id", targetId);
    if (dated) {
      const { start, end } = period(date, span);
      query = query
        .gte("at_time", start.toISOString())
        .lt("at_time", end.toISOString());
    }
    if (filter === "Personal") query = query.is("conversation_id", null);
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
  }, [
    research,
    client,
    room,
    w,
    me,
    filter,
    kind,
    limit,
    dated,
    date,
    span,
    targetId,
  ]);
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
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "event_responses",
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
  const personal = !room && target === "personal";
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
    if ((!selected?.writable && !personal) || busy) return;
    const form = e.currentTarget,
      data = new FormData(form),
      date = String(data.get("date") ?? ""),
      raw = String(data.get("drive") ?? "").trim();
    const link = driveReference(raw);
    if (raw && !link) {
      report("Use a valid Google Drive, Docs, Sheets or Slides link.");
      return;
    }
    const instant = date ? localInstant(date) : null;
    if (date && !instant) {
      report("Choose a valid time in your time zone.");
      return;
    }
    const dates =
      cadence === "Once"
        ? [instant]
        : occurrences(date, cadence, Number(data.get("count")));
    if (!dates) {
      report(
        "Choose a valid start and 2–52 dates. Check for times skipped by daylight saving.",
      );
      return;
    }
    const title = String(data.get("title")).trim();
    if (!title) {
      report("Enter a title.");
      return;
    }
    wait(true);
    report("");
    const details = taskDetails(data);
    if (research)
      details.labels = [
        "Research",
        ...details.labels.filter((l) => l.toLowerCase() !== "research"),
      ];
    const result = await client.from("channel_items").insert(
      dates.map((at_time) => ({
        workspace_id: w,
        conversation_id: selected?.id ?? null,
        author: me,
        kind,
        title,
        at_time,
        ...details,
        capacity: data.get("capacity") ? Number(data.get("capacity")) : null,
        drive_url: link?.href ?? null,
        priority: data.get("priority") ?? "Normal",
        assignees: data.getAll("assignee"),
      })),
    );
    if (result.error)
      report(
        result.error.message.includes("Invalid task details")
          ? "Check the step and label limits. Labels must be unique."
          : "Could not save. Check the channel and selected members.",
      );
    else {
      form.reset();
      repeat("Once");
      if (!room) choose("");
      if (dated && instant) changeDate(new Date(instant), span);
      if (dated && !instant) view("List");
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
        result.error.message.includes("Incomplete prerequisite")
          ? "Finish the prerequisites before completing this task."
          : "This item changed or access was removed. Review the latest version.",
      );
    await load();
    wait(false);
  }
  async function respond(item: Item, response: string) {
    if (busy) return;
    report("");
    wait(true);
    const table = client.from("event_responses");
    const result = item.event_responses.some((r) => r.person === me)
      ? await table
          .update({ response })
          .eq("event_id", item.id)
          .eq("person", me)
          .select("event_id")
          .single()
      : await table.insert({
          event_id: item.id,
          workspace_id: w,
          person: me,
          response,
        });
    if (result.error)
      report(
        result.error.message.includes("Sign-up full")
          ? "The last spot has been taken. Choose another response."
          : "Could not save RSVP. Check your access.",
      );
    await load();
    wait(false);
  }
  function card(item: Item) {
    const source = rooms.find((r) => r.id === item.conversation_id);
    if (!source && item.conversation_id) return null;
    const remaining =
      item.capacity === null
        ? null
        : Math.max(
            0,
            item.capacity -
              item.event_responses.filter((r) => r.response === "Going").length,
          );
    const enabled =
      tasks &&
      (source?.writable ?? item.author === me) &&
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
        {!room && (
          <small>{source ? label(source) : "Personal · Only you"}</small>
        )}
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
        {tasks && (
          <Steps item={item} client={client} enabled={enabled} load={load} />
        )}
        {tasks && (
          <Dependencies
            item={item}
            client={client}
            enabled={enabled}
            load={load}
          />
        )}
        {item.at_time && (
          <small>
            {tasks && !item.done && Date.parse(item.at_time) < now
              ? "Overdue · "
              : ""}
            {new Date(item.at_time).toLocaleString()}
          </small>
        )}
        {!tasks && source && (
          <div>
            {remaining !== null && (
              <small>
                {remaining} of {item.capacity} spots left. Choose Going to
                reserve a spot.
              </small>
            )}
            <label>
              RSVP
              <select
                aria-label={"RSVP for " + item.title}
                value={
                  item.event_responses.find((r) => r.person === me)?.response ??
                  ""
                }
                disabled={busy}
                onChange={(e) => void respond(item, e.target.value)}
              >
                <option value="" disabled>
                  Choose a response
                </option>
                {["Going", "Maybe", "Declined"].map((r) => (
                  <option
                    disabled={
                      r === "Going" &&
                      remaining === 0 &&
                      !item.event_responses.some(
                        (a) => a.person === me && a.response === "Going",
                      )
                    }
                    key={r}
                  >
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <details>
              <summary>Responses ({item.event_responses.length})</summary>
              {item.event_responses.map((r) => (
                <p key={r.person}>
                  {name(r.person)} · {r.response}
                </p>
              ))}
            </details>
          </div>
        )}
        {!tasks && source && (
          <Attendance client={client} dir={dir} room={source} event={item} />
        )}
        {source && (
          <Comments
            client={client}
            room={source}
            item={item}
            discuss={discuss}
          />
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
  const counts = new Map<string, number>();
  for (const item of visible)
    if (item.at_time) {
      const key = dateKey(new Date(item.at_time));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  return (
    <section className={"channelBoard" + (dated ? " calendar-main" : "")}>
      {room ? (
        <h2>{research ? "Research requests" : kind}</h2>
      ) : (
        <h1>{tasks ? kind : "Calendar"}</h1>
      )}
      {research && (
        <p>
          Assign evidence searches, link briefs and track progress. Tasks with
          the Research label appear here. Removing that label keeps the task in
          Tasks.
        </p>
      )}
      {research && room && (
        <Caselists client={client} room={room} dir={dir} discuss={discuss} />
      )}
      {targetId && (
        <button className="outline" onClick={() => pick("")}>
          Show all {kind.toLowerCase()}
        </button>
      )}
      {tasks && !targetId && (
        <div className="task-controls">
          <select
            aria-label="Task layout"
            value={mode}
            onChange={(e) => view(e.target.value)}
          >
            <option>List</option>
            <option>Board</option>
            <option>Calendar</option>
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
              ...(!room ? ["Personal"] : []),
            ].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </div>
      )}
      {dated && !tasks && !room && (
        <CalendarLinks now={now} client={client} w={w} rooms={rooms} />
      )}
      {dated && (
        <CalendarControls
          date={date}
          span={span}
          change={changeDate}
          counts={counts}
        />
      )}
      {!targetId && (room?.writable || !room) && (
        <details open={!!room} className="new-item">
          <summary>
            {research
              ? "New research request"
              : tasks
                ? "New task"
                : "New event"}
          </summary>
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
                  <option value="personal">Only me</option>
                  {eligible.map((r) => (
                    <option key={r.id} value={r.id}>
                      {label(r)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              {research ? "Research request" : tasks ? "Task" : "Event"} title
              <input name="title" maxLength={140} required />
            </label>
            <label>
              {tasks ? "Due date (optional)" : "Starts at"}
              <input
                type="datetime-local"
                name="date"
                required={!tasks || cadence !== "Once"}
                defaultValue={dated ? dateKey(date) + "T12:00" : undefined}
                key={dated ? dateKey(date) : "free"}
              />
            </label>
            {!tasks && !personal && (
              <label>
                Sign-up limit (optional)
                <input
                  type="number"
                  name="capacity"
                  min={1}
                  max={500}
                  placeholder="Unlimited"
                />
              </label>
            )}
            <label>
              Repeat
              <select value={cadence} onChange={(e) => repeat(e.target.value)}>
                {["Once", "Daily", "Weekly", "Every two weeks", "Monthly"].map(
                  (c) => (
                    <option key={c}>{c}</option>
                  ),
                )}
              </select>
            </label>
            {cadence !== "Once" && (
              <>
                <label>
                  Total occurrences
                  <input
                    name="count"
                    type="number"
                    required
                    min={2}
                    max={52}
                    defaultValue={4}
                  />
                </label>
                <small>
                  Includes the first date. Each occurrence is independent and
                  uses the same local time in{" "}
                  {Intl.DateTimeFormat().resolvedOptions().timeZone}.
                  {cadence === "Monthly"
                    ? " Short months use their last day."
                    : ""}
                </small>
              </>
            )}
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
                <details>
                  <summary>Add checklist and labels</summary>
                  <StepFields />
                </details>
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
            <button disabled={busy || (!selected && !personal)}>
              {research ? "Assign research" : tasks ? "Add task" : "Add event"}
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
