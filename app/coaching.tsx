import { Appointment, Rubric, criteria, type Meeting } from "./appointment";
import {
  useState,
  useEffect,
  useCallback,
  useRef,
  type FormEvent,
} from "react";
import type { Client, Directory } from "./api";
import type { Room } from "./rooms";
import { driveReference } from "./drive";

type Entry = {
  coaching_sessions: Meeting[];
  id: string;
  subject: string;
  kind: string;
  notes: string;
  learner: string;
  coach: string;
  link: string | null;
  created_at: string;
  previous: string | null;
};
export function Coaching({
  client,
  dir,
  room,
}: {
  client: Client;
  dir: Directory;
  room: Room;
}) {
  const me = dir.me.user_id,
    c = room.id;
  const [rows, list] = useState<Entry[]>([]),
    [busy, wait] = useState(false),
    [error, report] = useState(""),
    [prior, select] = useState<Entry | null>(null),
    [limit, more] = useState(20),
    [filter, show] = useState("All");
  const editor = useRef<HTMLDetailsElement>(null),
    ticket = useRef(0);
  const name = (id: string) =>
    dir.members.find((m) => m.user_id === id)?.display_name ?? "Former member";
  const coaches = dir.members.filter(
    (m) =>
      m.status === "active" &&
      m.user_id !== me &&
      room.people?.includes(m.user_id) &&
      m.roles.some((r) => r.kind === "coach"),
  );
  const load = useCallback(async () => {
    const n = ++ticket.current;
    let q = client
      .from("coaching_entries")
      .select("*,coaching_sessions(id,starts_at,minutes,status,proposed_by)")
      .eq("conversation_id", c)
      .order("created_at", { ascending: false })
      .limit(limit + 1);
    if (filter !== "All") q = q.eq("kind", filter);
    const result = await q;
    if (n !== ticket.current) return;
    list(result.data ?? []);
    if (result.error) report("Coaching records unavailable.");
  }, [client, c, limit, filter]);
  useEffect(() => {
    const sync = () => void load();
    queueMicrotask(sync);
    const timer = setInterval(() => {
      if (!document.hidden) sync();
    }, 20000);
    window.addEventListener("nexus-access", sync);
    window.addEventListener("focus", sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener("nexus-access", sync);
      window.removeEventListener("focus", sync);
    };
  }, [load]);
  const feedback = prior?.coach === me;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      data = new FormData(form),
      raw = String(data.get("link") ?? "").trim(),
      drive = driveReference(raw);
    if (raw && !drive) {
      report("Enter a valid Google Drive link.");
      return;
    }
    const body = String(data.get("notes")).trim();
    if (!body) {
      report("Add notes before submitting.");
      return;
    }
    const ratings = feedback
      ? criteria.filter((k) => data.get(k)).map((k) => k + " · " + data.get(k))
      : [];
    const notes = [body, ...ratings].join("\n");
    if (notes.length > 4000) {
      report("Shorten the feedback to fit the rubric.");
      return;
    }
    wait(true);
    report("");
    const result = await client.rpc("add_coaching", {
      c,
      mentor: prior?.coach ?? data.get("mentor"),
      category: feedback ? "Feedback" : prior ? "Submission" : data.get("kind"),
      title: prior?.subject ?? data.get("title"),
      body: notes,
      drive: drive?.href ?? null,
      prior: prior?.id ?? null,
    });
    if (result.error)
      report("Could not save. Check team access and the selected coach.");
    else {
      form.reset();
      select(null);
      show("All");
      if (editor.current) editor.current.open = false;
      await load();
    }
    wait(false);
  }
  const kinds = ["Submission", "Goal", "Ballot"];
  return (
    <section className="channelBoard">
      <h2>Coaching portfolio</h2>
      <p>
        Each entry is visible to its author and the selected coach. Feedback
        goes to the submitter. Google controls access to linked files.
      </p>
      {room.writable && (
        <details ref={editor} className="new-item">
          <summary>
            {prior
              ? feedback
                ? "Give feedback"
                : "Submit revision"
              : "New coaching entry"}
          </summary>
          <form key={prior?.id ?? "new"} onSubmit={save}>
            {prior ? (
              <>
                <strong>
                  {prior.subject} ·{" "}
                  {name(feedback ? prior.learner : prior.coach)}
                </strong>
                <small>
                  Responding to {new Date(prior.created_at).toLocaleString()}
                </small>
              </>
            ) : coaches.length ? (
              <>
                <label>
                  Coach
                  <select required name="mentor" defaultValue="">
                    <option value="">Choose a coach</option>
                    {coaches.map((m) => (
                      <option value={m.user_id} key={m.user_id}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Entry type
                  <select name="kind">
                    {kinds.map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Entry title
                  <input required maxLength={140} name="title" />
                </label>
              </>
            ) : (
              <p>Add an active coach to this private team before submitting.</p>
            )}
            {(prior || !!coaches.length) && (
              <>
                <label>
                  {feedback ? "Private feedback" : "Coaching notes"}
                  <textarea name="notes" maxLength={4000} required />
                </label>
                <label>
                  Drive reference (optional)
                  <input name="link" type="url" maxLength={2048} />
                </label>
                {feedback && <Rubric />}
                <button disabled={busy}>Save private entry</button>
              </>
            )}
            {prior && (
              <button
                type="button"
                className="quiet"
                onClick={() => select(null)}
              >
                Cancel
              </button>
            )}
          </form>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
      <label>
        Portfolio filter
        <select
          value={filter}
          onChange={(e) => {
            show(e.target.value);
            list([]);
          }}
        >
          {["All", ...kinds, "Feedback"].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <button
        className="outline"
        onClick={() => {
          report("");
          void load();
        }}
      >
        Refresh portfolio
      </button>
      {!rows.length && !error && <p>No matching entries.</p>}
      {rows.slice(0, limit).map((r) => {
        const link = driveReference(r.link ?? "");
        return (
          <div className="item" key={r.id}>
            <strong>{r.subject}</strong>
            <p>
              {r.previous && r.kind === "Submission" ? "Revision" : r.kind} ·{" "}
              {name(r.learner)} with {name(r.coach)} ·{" "}
              {new Date(r.created_at).toLocaleString()}
            </p>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {r.notes}
            </p>
            {link && (
              <a href={link.href} target="_blank" rel="noopener noreferrer">
                Open in Google
              </a>
            )}
            {r.previous && (
              <small>
                {" "}
                In response to{" "}
                {rows.find((v) => v.id === r.previous)?.subject ??
                  "an earlier submission"}
              </small>
            )}
            {r.kind === "Submission" && (
              <Appointment
                entry={r.id}
                client={client}
                meetings={r.coaching_sessions}
                me={me}
                writable={room.writable}
                load={load}
              />
            )}
            {r.kind === "Submission" && room.writable && (
              <button
                className="quiet"
                onClick={() => {
                  select(r);
                  if (editor.current) {
                    editor.current.open = true;
                    editor.current.scrollIntoView({ block: "center" });
                  }
                }}
              >
                {r.coach === me ? "Give feedback" : "Submit revision"}
              </button>
            )}
          </div>
        );
      })}
      {rows.length > limit && (
        <button onClick={() => more(limit + 20)}>Older entries</button>
      )}
    </section>
  );
}
