import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { Client, Directory } from "./api";
import type { Room } from "./rooms";
import { localInstant } from "./dates";
import { power } from "./model";

export type Poll = {
  id: string;
  author: string;
  conversation_id: string;
  question: string;
  choices: string[];
  closes_at: string;
  anonymous: boolean;
  multiple: boolean;
};
type Status = {
  closed: boolean;
  voted: boolean;
  totals: number[] | null;
  named: { person: string; answers: number[] }[] | null;
};
type Props = { client: Client; dir: Directory };
export function Ballot({ client, dir, poll }: { poll: Poll } & Props) {
  const [state, set] = useState<Status | null>(null),
    [error, report] = useState(""),
    [busy, wait] = useState(false);
  const revision = useRef(0);
  const load = useCallback(async () => {
    const n = ++revision.current;
    const result = await client.rpc("poll_status", { pid: poll.id });
    if (n !== revision.current) return;
    set(result.error ? null : result.data);
    if (result.error) report("This poll is unavailable.");
  }, [client, poll.id]);
  useEffect(() => {
    queueMicrotask(() => void load());
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 20000);
    return () => clearInterval(timer);
  }, [load]);
  async function submit(answers?: number[]) {
    if (busy) return;
    if (!answers && !confirm("Close voting now? This cannot be undone."))
      return;
    if (answers && !answers.length) {
      report("Select an option.");
      return;
    }
    wait(true);
    report("");
    const result = answers
      ? await client.rpc("cast_vote", { pid: poll.id, answers })
      : await client.rpc("close_poll", { pid: poll.id });
    if (result.error)
      report(
        "Could not save. Check the deadline, selection and current permissions.",
      );
    await load();
    wait(false);
  }
  return (
    <div className="ballot">
      <p>
        {poll.anonymous
          ? "Anonymous choices. Nexus records that you voted and counts your choices separately. Totals appear when voting closes. Small groups may still be able to infer choices."
          : "Named vote. Participants can see names and choices after voting or when voting closes."}
      </p>
      {error && <p aria-live="polite">{error}</p>}
      {state && (
        <>
          {!state.closed && !state.voted && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit(
                  new FormData(e.currentTarget).getAll("vote").map(Number),
                );
              }}
            >
              <fieldset>
                <legend>
                  {poll.multiple ? "Choose one or more" : "Choose one"}
                </legend>
                {poll.choices.map((option, i) => (
                  <label className="check" key={i}>
                    <input
                      name="vote"
                      type={poll.multiple ? "checkbox" : "radio"}
                      value={i + 1}
                    />
                    {option}
                  </label>
                ))}
              </fieldset>
              <button disabled={busy}>Submit vote</button>
            </form>
          )}
          {state.voted && <p>Vote recorded.</p>}
          {state.closed && <p>Voting closed.</p>}
          {state.totals && (
            <ul>
              {poll.choices.map((option, i) => (
                <li key={i}>
                  {option} · {state.totals![i]}
                  {state.named && (
                    <small>
                      {state.named
                        .filter((n) => n.answers.includes(i + 1))
                        .map(
                          (n) =>
                            dir.members.find((m) => m.user_id === n.person)
                              ?.display_name ?? "Former member",
                        )
                        .join(", ")}
                    </small>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!state.closed &&
            (dir.me.user_id === poll.author || power(dir.me) > 1) && (
              <button
                className="outline"
                disabled={busy}
                onClick={() => submit()}
              >
                Close poll
              </button>
            )}
        </>
      )}
      <button
        className="quiet"
        disabled={busy}
        onClick={() => {
          report("");
          void load();
        }}
      >
        Refresh results
      </button>
    </div>
  );
}
export function Polls({ client, dir }: Props) {
  const w = dir.space.id;
  const [rows, list] = useState<Poll[]>([]),
    [rooms, update] = useState<Room[]>([]),
    [limit, more] = useState(20);
  const [error, report] = useState(""),
    [busy, wait] = useState(false),
    [active, show] = useState(""),
    [loaded, ready] = useState(false);
  const ticket = useRef(0);
  const load = useCallback(async () => {
    const n = ++ticket.current;
    const [access, posts] = await Promise.all([
      client.rpc("rooms", { w }),
      client
        .from("polls")
        .select(
          "id,conversation_id,author,question,choices,closes_at,anonymous,multiple",
        )
        .eq("workspace_id", w)
        .order("created_at", { ascending: false })
        .limit(limit + 1),
    ]);
    if (ticket.current !== n) return;
    update(access.data ?? []);
    list(posts.data ?? []);
    ready(true);
    if (access.error || posts.error) report("Could not load polls.");
  }, [client, w, limit]);
  useEffect(() => {
    const sync = () => void load();
    const timer = setInterval(() => {
      if (!document.hidden) sync();
    }, 30000);
    queueMicrotask(sync);
    window.addEventListener("nexus-access", sync);
    window.addEventListener("focus", sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener("nexus-access", sync);
      window.removeEventListener("focus", sync);
    };
  }, [load]);
  const eligible = rooms.filter((room) => room.writable);
  function name(room: Room) {
    return room.direct
      ? room.people
          ?.filter((p) => p !== dir.me.user_id)
          .map(
            (p) =>
              dir.members.find((m) => m.user_id === p)?.display_name ||
              "Former member",
          )
          .join(", ")
      : room.name;
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      data = new FormData(form);
    const options = String(data.get("options"))
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
    const deadline = localInstant(String(data.get("deadline")));
    const subject = String(data.get("subject")).trim();
    if (
      !subject ||
      options.length < 2 ||
      options.length > 12 ||
      options.some((s) => s.length > 120) ||
      new Set(options.map((v) => v.toLowerCase())).size !== options.length ||
      !deadline ||
      Date.parse(deadline) <= Date.now()
    ) {
      report(
        "Enter a question, 2–12 distinct options of up to 120 characters and a future closing time.",
      );
      return;
    }
    wait(true);
    report("");
    const result = await client.rpc("make_poll", {
      w,
      c: data.get("channel"),
      subject,
      options,
      deadline,
      hidden: data.has("hidden"),
      multi: data.has("multi"),
    });
    if (result.error)
      report("Could not create the poll. Check access and closing time.");
    else {
      form.reset();
      show(result.data);
      await load();
      form.closest("details")?.removeAttribute("open");
    }
    wait(false);
  }
  return (
    <article className="polls">
      <h1>Polls</h1>
      <p>Each conversation has its own audience. One submission per member.</p>
      {!!eligible.length && (
        <details className="new-item">
          <summary>New poll</summary>
          <form onSubmit={create}>
            <label>
              Audience
              <select name="channel" defaultValue="" required>
                <option value="">Select a conversation</option>
                {eligible.map((r) => (
                  <option key={r.id} value={r.id}>
                    {name(r)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Question
              <input name="subject" maxLength={300} required />
            </label>
            <label>
              Choices, one per line
              <textarea name="options" required maxLength={1600} />
            </label>
            <label>
              Close voting at
              <input name="deadline" type="datetime-local" required />
            </label>
            <label className="check">
              <input type="checkbox" name="hidden" defaultChecked />
              Anonymous choices
            </label>
            <label className="check">
              <input type="checkbox" name="multi" />
              Allow multiple choices
            </label>
            <button disabled={busy}>Publish poll</button>
          </form>
        </details>
      )}
      {error && <p aria-live="polite">{error}</p>}
      <button
        className="outline"
        onClick={() => {
          report("");
          void load();
        }}
      >
        Refresh polls
      </button>
      {loaded && !error && !rows.length && <p>No polls yet.</p>}
      {rows.slice(0, limit).map((p) => {
        const room = rooms.find((r) => r.id === p.conversation_id);
        return room ? (
          <section key={p.id} className="item">
            <button
              aria-expanded={active === p.id}
              className="quiet"
              onClick={() => show(active === p.id ? "" : p.id)}
            >
              {p.question}
            </button>
            <small>
              {name(room)} · {p.anonymous ? "Anonymous" : "Named"} · Deadline{" "}
              {new Date(p.closes_at).toLocaleString()}
            </small>
            {active === p.id && <Ballot client={client} dir={dir} poll={p} />}
          </section>
        ) : null;
      })}
      {rows.length > limit && (
        <button onClick={() => more(limit + 20)}>Show more</button>
      )}
    </article>
  );
}
