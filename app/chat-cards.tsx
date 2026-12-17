import { useState, useEffect, useCallback, useRef } from "react";
import type { Client, Directory } from "./api";
import { Ballot, type Poll } from "./polls";
type Props = { client: Client; dir: Directory };
export type Cards = {
  poll: Poll | null;
  event: {
    id: string;
    title: string;
    at_time: string;
    capacity: number | null;
  } | null;
};
type Choice = { id: string; kind: "poll" | "event"; label: string };
export function PostCard({
  client,
  dir,
  c,
  sent,
}: Props & { c: string; sent: () => void }) {
  const [choices, list] = useState<Choice[]>([]),
    [error, report] = useState(""),
    [busy, wait] = useState(false),
    [limit, more] = useState(25),
    [open, expand] = useState(false);
  const box = useRef<HTMLDetailsElement>(null);
  const retry = useRef({ target: "", token: "" });
  useEffect(() => {
    if (!open) return;
    let live = true;
    async function load() {
      const [polls, events] = await Promise.all([
        client
          .from("polls")
          .select("id,question,closes_at")
          .eq("conversation_id", c)
          .order("created_at", { ascending: false })
          .limit(limit),
        client
          .from("channel_items")
          .select("id,title,at_time")
          .eq("conversation_id", c)
          .eq("kind", "Events")
          .order("created_at", { ascending: false })
          .limit(limit),
      ]);
      if (!live) return;
      if (polls.error || events.error) {
        report("Could not load this conversation’s polls and events.");
        list([]);
        return;
      }
      list([
        ...polls.data.map((p) => ({
          id: p.id,
          kind: "poll" as const,
          label: p.question + " · " + new Date(p.closes_at).toLocaleString(),
        })),
        ...events.data.map((e) => ({
          id: e.id,
          kind: "event" as const,
          label: e.title + " · " + new Date(e.at_time).toLocaleString(),
        })),
      ]);
    }
    void load();
    return () => {
      live = false;
    };
  }, [open, client, c, limit]);
  return (
    <details
      ref={box}
      className="chat-picker"
      onToggle={(e) => {
        expand(e.currentTarget.open);
        report("");
      }}
    >
      <summary>Share a poll or event</summary>
      <p>
        Choose an item from this conversation. Create new ones in Polls or
        Calendar.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const choice = choices.find(
            (x) => x.id === new FormData(e.currentTarget).get("target"),
          );
          if (!choice) return;
          wait(true);
          report("");
          if (retry.current.target !== choice.id)
            retry.current = { target: choice.id, token: crypto.randomUUID() };
          const result = await client.rpc("post_card", {
            w: dir.space.id,
            c,
            kind: choice.kind,
            target: choice.id,
            token: retry.current.token,
          });
          if (result.error)
            report("Could not share. Check your permissions and try again.");
          else {
            retry.current.target = "";
            if (box.current) box.current.open = false;
            sent();
          }
          wait(false);
        }}
      >
        <select
          name="target"
          aria-label="Poll or event"
          required
          defaultValue=""
        >
          <option value="">Select a poll or event</option>
          {choices.map((x) => (
            <option key={x.id} value={x.id}>
              {x.kind === "poll" ? "Poll" : "Event"} · {x.label}
            </option>
          ))}
        </select>
        {choices.length >= limit && limit < 1000 && (
          <button
            type="button"
            className="quiet"
            onClick={() => more(limit + 25)}
          >
            Load older items
          </button>
        )}
        <button disabled={busy || !choices.length}>Post in chat</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
function RSVP({
  event,
  client,
  dir,
}: Props & { event: NonNullable<Cards["event"]> }) {
  const [mine, set] = useState(""),
    [count, total] = useState<number | null>(null),
    [error, report] = useState(""),
    [busy, wait] = useState(false);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const n = ++revision.current;
    const result = await client
      .from("event_responses")
      .select("person,response")
      .eq("event_id", event.id);
    if (revision.current !== n) return;
    if (result.error) {
      report("Could not load RSVPs.");
      total(null);
      return;
    }
    set(result.data.find((r) => r.person === dir.me.user_id)?.response ?? "");
    total(result.data.filter((r) => r.response === "Going").length);
  }, [client, event.id, dir.me.user_id]);
  useEffect(() => {
    queueMicrotask(() => void refresh());
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 20000);
    return () => clearInterval(timer);
  }, [refresh]);
  return (
    <>
      {count !== null && (
        <>
          <p>
            {count} going
            {event.capacity !== null
              ? " · " + Math.max(0, event.capacity - count) + " spots left"
              : ""}
          </p>
          <label>
            RSVP
            <select
              value={mine}
              disabled={busy}
              onChange={async (e) => {
                const response = e.target.value;
                wait(true);
                report("");
                const table = client.from("event_responses");
                const result = mine
                  ? await table
                      .update({ response })
                      .eq("event_id", event.id)
                      .eq("person", dir.me.user_id)
                      .select("event_id")
                      .single()
                  : await table.insert({
                      workspace_id: dir.space.id,
                      event_id: event.id,
                      person: dir.me.user_id,
                      response,
                    });
                if (result.error)
                  report("Could not save. Check capacity and access.");
                await refresh();
                wait(false);
              }}
            >
              <option value="" disabled>
                Choose a response
              </option>
              {["Going", "Maybe", "Declined"].map((r) => (
                <option
                  key={r}
                  disabled={
                    r === "Going" &&
                    mine !== r &&
                    event.capacity !== null &&
                    count >= event.capacity
                  }
                >
                  {r}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        className="quiet"
        disabled={busy}
        onClick={() => {
          report("");
          void refresh();
        }}
      >
        Refresh RSVPs
      </button>
    </>
  );
}
export function ChatCard({ client, dir, poll, event }: Props & Cards) {
  const [open, expand] = useState(false);
  if (!poll && !event) return null;
  return (
    <section className="chat-card">
      <strong>{poll?.question ?? event?.title}</strong>
      <small>
        {poll
          ? (poll.anonymous ? "Anonymous poll" : "Named poll") +
            " · Deadline " +
            new Date(poll.closes_at).toLocaleString()
          : new Date(event!.at_time).toLocaleString()}
      </small>
      <details onToggle={(e) => expand(e.currentTarget.open)}>
        <summary>{poll ? "Vote or see results" : "Respond to event"}</summary>
        {open &&
          (poll ? (
            <Ballot client={client} dir={dir} poll={poll} />
          ) : (
            <RSVP client={client} dir={dir} event={event!} />
          ))}
      </details>
    </section>
  );
}
