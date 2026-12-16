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

type Props = { client: Client; dir: Directory };
type Sheet = {
  id: string;
  author: string;
  conversation_id: string;
  title: string;
  kind: string;
  questions: string[];
  capacity: number;
  closes_at: string;
};
type Entry = { respondent: string; answers: string[]; submitted_at: string };
function Responses({ client, dir, sheet }: { sheet: Sheet } & Props) {
  const fid = sheet.id,
    me = dir.me.user_id,
    author = sheet.author === me;
  const [rows, list] = useState<Entry[]>([]),
    [open, allow] = useState<boolean | null>(null),
    [busy, wait] = useState(false),
    [error, report] = useState("");
  const [limit, more] = useState(10);
  const revision = useRef(0);
  const load = useCallback(async () => {
    const n = ++revision.current;
    const [available, mine, all] = await Promise.all([
      client.rpc("form_open", { fid }),
      client
        .from("form_answers")
        .select("*")
        .eq("form_id", fid)
        .eq("respondent", me),
      author
        ? client
            .from("form_answers")
            .select("*")
            .eq("form_id", fid)
            .order("submitted_at", { ascending: false })
            .order("respondent")
            .limit(limit + 1)
        : null,
    ]);
    if (n !== revision.current) return;
    if (available.error || mine.error || all?.error) {
      report("Responses unavailable. Please refresh.");
      allow(null);
      list([]);
      return;
    }
    allow(available.data);
    const first = mine.data ?? [];
    list([...first, ...(all?.data ?? []).filter((e) => e.respondent !== me)]);
  }, [client, fid, me, author, limit]);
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
  const submitted = rows.some((e) => e.respondent === me);
  async function save(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy) return;
    if (!event && !confirm("Close this form permanently?")) return;
    const entries = event
      ? new FormData(event.currentTarget)
          .getAll("answer")
          .map((v) => String(v).trim())
      : null;
    if (entries?.some((v) => !v)) {
      report("Answer each question.");
      return;
    }
    wait(true);
    report("");
    const result = entries
      ? await client.rpc("submit_channel_form", { fid, entries })
      : await client.rpc("close_channel_form", { fid });
    if (result.error) report("Could not save. Check availability and access.");
    await load();
    wait(false);
  }
  return (
    <div>
      <p>
        Named responses are visible to the form author and the person who
        submitted them. You can submit once.
      </p>
      {open === false && <p>Closed or full.</p>}
      {open && !submitted && (
        <form onSubmit={save}>
          {sheet.questions.map((q) => (
            <label key={q}>
              {q}
              <textarea name="answer" maxLength={2000} required />
            </label>
          ))}
          <button disabled={busy}>Submit response</button>
        </form>
      )}
      {submitted && <p role="status">Response recorded.</p>}
      {author && open && (
        <button className="outline" disabled={busy} onClick={() => save()}>
          Close form
        </button>
      )}
      <button
        className="quiet"
        disabled={busy}
        onClick={() => {
          report("");
          void load();
        }}
      >
        Refresh responses
      </button>
      {error && <p role="alert">{error}</p>}
      {author && <h3>Responses</h3>}
      {author && open !== null && !rows.length && <p>No responses yet.</p>}
      {rows.slice(0, limit).map((e) => (
        <details key={e.respondent} className="item">
          <summary>
            {e.respondent === me
              ? "Your response"
              : (dir.members.find((m) => m.user_id === e.respondent)
                  ?.display_name ?? "Former member")}{" "}
            · {new Date(e.submitted_at).toLocaleString()}
          </summary>
          {sheet.questions.map((q, i) => (
            <div key={q}>
              <strong>{q}</strong>
              <p style={{ whiteSpace: "pre-wrap" }}>{e.answers[i]}</p>
            </div>
          ))}
        </details>
      ))}
      {rows.length > limit && (
        <button onClick={() => more(limit + 10)}>More responses</button>
      )}
    </div>
  );
}
export function Forms({ client, dir }: Props) {
  const w = dir.space.id;
  const [rows, list] = useState<Sheet[]>([]),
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
        .from("channel_forms")
        .select("*")
        .eq("workspace_id", w)
        .order("created_at", { ascending: false })
        .limit(limit + 1),
    ]);
    if (ticket.current !== n) return;
    update(access.data ?? []);
    list(posts.data ?? []);
    ready(true);
    if (access.error || posts.error) report("Could not load forms.");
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
    const prompts = String(data.get("questions"))
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
    const deadline = localInstant(String(data.get("deadline")));
    const subject = String(data.get("subject")).trim();
    if (
      !subject ||
      !prompts.length ||
      prompts.length > 10 ||
      prompts.some((s) => s.length > 200) ||
      new Set(prompts.map((v) => v.toLowerCase())).size !== prompts.length ||
      !deadline ||
      Date.parse(deadline) <= Date.now()
    ) {
      report(
        "Enter a title, 1–10 distinct questions of up to 200 characters and a future closing time.",
      );
      return;
    }
    wait(true);
    report("");
    const result = await client.rpc("create_channel_form", {
      w,
      c: data.get("channel"),
      subject,
      prompts,
      deadline,
      purpose: data.get("purpose"),
      slots: Number(data.get("slots")),
    });
    if (result.error)
      report("Could not create the form. Check access and closing time.");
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
      <h1>Forms</h1>
      <p>Collect feedback, applications and sign-ups from a conversation.</p>
      {!!eligible.length && (
        <details className="new-item">
          <summary>New form</summary>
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
              Purpose
              <select name="purpose">
                {["Feedback", "Application", "Sign-up", "Questionnaire"].map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
            </label>
            <label>
              Form title
              <input name="subject" maxLength={180} required />
            </label>
            <label>
              Questions, one per line
              <textarea name="questions" required maxLength={2100} />
            </label>
            <label>
              Response limit
              <input
                type="number"
                min={1}
                max={1000}
                defaultValue={100}
                name="slots"
                required
              />
            </label>
            <label>
              Close form at
              <input name="deadline" type="datetime-local" required />
            </label>
            <button disabled={busy}>Publish form</button>
          </form>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        className="outline"
        onClick={() => {
          report("");
          void load();
        }}
      >
        Refresh forms
      </button>
      {loaded && !error && !rows.length && <p>No forms yet.</p>}
      {rows.slice(0, limit).map((p) => {
        const room = rooms.find((r) => r.id === p.conversation_id);
        return room ? (
          <section key={p.id} className="item">
            <button
              aria-expanded={active === p.id}
              className="quiet"
              onClick={() => show(active === p.id ? "" : p.id)}
            >
              {p.title}
            </button>
            <small>
              {p.kind} · {name(room)} · By{" "}
              {dir.members.find((m) => m.user_id === p.author)?.display_name ??
                "Former member"}{" "}
              · Limit {p.capacity} · Closes{" "}
              {new Date(p.closes_at).toLocaleString()}
            </small>
            {active === p.id && (
              <Responses client={client} dir={dir} sheet={p} />
            )}
          </section>
        ) : null;
      })}
      {rows.length > limit && (
        <button onClick={() => more(limit + 20)}>Show more</button>
      )}
    </article>
  );
}
