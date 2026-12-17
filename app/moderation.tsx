import {
  useState,
  useEffect,
  useCallback,
  useRef,
  type FormEvent,
} from "react";
import type { Client, Directory } from "./api";

export function Report({
  client,
  id,
  version,
}: {
  client: Client;
  id: number;
  version: number;
}) {
  const [busy, wait] = useState(false),
    [status, say] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      details = String(new FormData(form).get("reason")).trim();
    if (!details) {
      say("Enter a reason.");
      return;
    }
    wait(true);
    say("");
    const result = await client.rpc("report_message", {
      mid: id,
      expected: version,
      details,
    });
    if (result.error)
      say(
        "Unable to report. Check whether the post changed or try again later.",
      );
    else {
      form.reset();
      say("This version has been reported.");
    }
    wait(false);
  }
  return (
    <details className="new-item">
      <summary>Report message</summary>
      <p>
        Other workspace administrators can review your name, the sender, this
        message version and your reason. The sender cannot review this report.
        Reports are not monitored in real time.
      </p>
      <form onSubmit={submit}>
        <label>
          Reason for reporting
          <textarea name="reason" required maxLength={1000} />
        </label>
        <button disabled={busy}>Submit report</button>
      </form>
      {status && <p role="status">{status}</p>}
    </details>
  );
}
type RecordView = {
  reporter: string;
  sender: string;
  reason: string;
  body: string | null;
  changed: boolean;
};
export function Review({ client, dir }: { client: Client; dir: Directory }) {
  const w = dir.space.id;
  const [cases, list] = useState<{ case_id: string; submitted: string }[]>([]),
    [current, show] = useState<{ id: string; record: RecordView } | null>(null),
    [error, report] = useState(""),
    [busy, wait] = useState(false),
    [loaded, ready] = useState(false);
  const ticket = useRef(0);
  const name = (id: string) =>
    dir.members.find((m) => m.user_id === id)?.display_name ?? "Former member";
  const load = useCallback(async () => {
    const n = ++ticket.current;
    show(null);
    const result = await client.rpc("report_queue", { w });
    if (ticket.current !== n) return;
    if (result.error) report("Reports unavailable.");
    list(result.data ?? []);
    ready(true);
  }, [client, w]);
  useEffect(() => {
    const sync = () => void load();
    const clear = () => {
      ticket.current++;
      show(null);
      wait(false);
    };
    const hide = () => {
      if (document.hidden) clear();
    };
    queueMicrotask(sync);
    window.addEventListener("nexus-access", sync);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("nexus-access", sync);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [load]);
  async function act(case_id: string, decision: string | null) {
    if (busy) return;
    if (decision && !confirm("Close this report as " + decision + "?")) return;
    const n = ++ticket.current;
    wait(true);
    report("");
    show(null);
    const result = await client.rpc("review_report", { case_id, decision });
    wait(false);
    if (ticket.current !== n) return;
    if (result.error) report("Review unavailable. Refresh the queue.");
    else if (decision) await load();
    else show({ id: case_id, record: result.data });
  }
  return (
    <section className="review">
      <h2>Message reports</h2>
      <p>
        Opening a report is logged. You can review the reported version only.
        Reports involving you are excluded.
      </p>
      <button
        className="outline"
        disabled={busy}
        onClick={() => {
          report("");
          void load();
        }}
      >
        Refresh reports
      </button>
      {error && <p role="alert">{error}</p>}
      {loaded && !cases.length && !error && <p>No open reports for you.</p>}
      {cases.map((row) => (
        <div key={row.case_id} className="item">
          <button
            className="quiet"
            disabled={busy}
            onClick={() => act(row.case_id, null)}
          >
            Review report · {new Date(row.submitted).toLocaleString()}
          </button>
          {current?.id === row.case_id && (
            <div>
              <p>Reported by {name(current.record.reporter)}</p>
              <blockquote>{current.record.reason}</blockquote>
              <p>
                Message from {name(current.record.sender)}
                {current.record.changed ? " · Since edited or deleted" : ""}
              </p>
              <blockquote>
                {current.record.body ?? "Original text unavailable"}
              </blockquote>
              <p>
                Use Members for any separate account action. Closing a report
                does not change membership or delete the message.
              </p>
              <button
                disabled={busy}
                onClick={() => act(row.case_id, "Reviewed")}
              >
                Mark reviewed
              </button>
              <button
                className="outline"
                disabled={busy}
                onClick={() => act(row.case_id, "Dismissed")}
              >
                Dismiss report
              </button>
              <button className="quiet" onClick={() => show(null)}>
                Hide details
              </button>
            </div>
          )}
        </div>
      ))}
      {cases.length === 100 && <p>Showing the first 100 open reports.</p>}
    </section>
  );
}
