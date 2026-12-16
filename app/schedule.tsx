import { useState, useRef } from "react";
import { Clock } from "lucide-react";
import type { Client } from "./api";
type Job = { body: string; id: string; due: string; state: string };
export function Schedule({
  client,
  c,
  w,
  root,
  draft,
  flush,
  clear,
  writable,
}: {
  client: Client;
  c: string;
  w: string;
  root: number | null;
  draft: { token: string; text: string };
  flush: () => Promise<boolean>;
  clear: () => void;
  writable: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [jobs, set] = useState<Job[]>([]),
    [error, report] = useState(""),
    [busy, wait] = useState(false);
  async function refresh() {
    const result = await client
      .from("outbox")
      .select("id,body,due,state")
      .eq("conversation_id", c)
      .order("due");
    if (result.error) report("Could not check scheduled messages.");
    else set(result.data);
  }
  return (
    <>
      <button
        className="quiet"
        type="button"
        aria-label="Scheduled messages"
        onClick={() => {
          report("");
          void refresh();
          ref.current?.showModal();
        }}
      >
        <Clock />
      </button>
      <dialog ref={ref} aria-label="Scheduled messages">
        <button
          className="quiet"
          type="button"
          onClick={() => ref.current?.close()}
        >
          Close
        </button>
        <h2>Scheduled messages</h2>
        {writable && draft.text.trim() ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const delivery = new Date(
                String(new FormData(e.currentTarget).get("due")),
              );
              if (!Number.isFinite(+delivery) || +delivery <= Date.now()) {
                report("Choose a future date and time.");
                return;
              }
              wait(true);
              if (!(await flush())) {
                report(
                  "Resolve the draft conflict or reconnect before scheduling.",
                );
                wait(false);
                return;
              }
              const result = await client.rpc("schedule_post", {
                c,
                w,
                root,
                content: draft.text,
                token: draft.token,
                delivery: delivery.toISOString(),
              });
              if (result.error)
                report(
                  "Scheduling failed. Check permissions and choose a time within a year.",
                );
              else {
                clear();
                report("");
                await refresh();
              }
              wait(false);
            }}
          >
            <p>{draft.text}</p>
            <label>
              Send at (local time)
              <input required type="datetime-local" name="due" />
            </label>
            <button disabled={busy}>Schedule send</button>
          </form>
        ) : (
          <p>Write a draft and open this menu to schedule delivery.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {jobs.map((job) => (
          <section key={job.id}>
            <strong>
              {new Date(job.due).toLocaleString()} · {job.state}
            </strong>
            <p>{job.body}</p>
            <button
              className="outline"
              type="button"
              disabled={busy}
              onClick={async () => {
                wait(true);
                const result = await client
                  .from("outbox")
                  .delete()
                  .eq("id", job.id)
                  .select("id")
                  .single();
                if (result.error)
                  report("Unable to cancel. It may already have been sent.");
                await refresh();
                wait(false);
              }}
            >
              {job.state === "pending" ? "Cancel delivery" : "Dismiss"}
            </button>
          </section>
        ))}
      </dialog>
    </>
  );
}
