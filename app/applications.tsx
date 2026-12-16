import { useCallback, useEffect, useState } from "react";
import type { Client } from "./api";
type Entry = { id: string; title: string; state: string };
type Request = { applicant: string; display_name: string; statement: string };
export function Applications({ client, w }: { client: Client; w?: string }) {
  const [queue, setQueue] = useState<Request[]>([]),
    [options, setOptions] = useState<Entry[]>([]);
  const [error, setError] = useState(false),
    [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (w) {
      const { data, error } = await client
        .from("applications")
        .select("applicant,display_name,statement")
        .eq("workspace_id", w)
        .is("decision", null);
      setError(!!error);
      setQueue(data || []);
    } else {
      const { data, error } = await client.rpc("eligibility");
      setError(!!error);
      setOptions(data || []);
    }
  }, [client, w]);
  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);
  async function send(method: string, params: Record<string, string>) {
    setBusy(true);
    const { error } = await client.rpc(method, params);
    if (error) setError(true);
    else {
      await load();
      if (w) window.dispatchEvent(new Event("focus"));
    }
    setBusy(false);
  }
  return (
    <>
      {error && (
        <button onClick={load}>Application request failed. Refresh</button>
      )}
      {options.map((o) =>
        o.state !== "available" ? (
          <p key={o.id}>
            {o.title} ·{" "}
            {o.state === "pending" ? "Awaiting review" : "Application declined"}
          </p>
        ) : (
          <form
            key={o.id}
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void send("apply_membership", {
                w: o.id,
                nickname: String(form.get("nickname")),
                reason: String(form.get("reason")),
              });
            }}
          >
            <h2>Apply to {o.title}</h2>
            <label>
              Preferred name
              <input name="nickname" required maxLength={80} />
            </label>
            <label>
              Why would you like to join?
              <textarea name="reason" required maxLength={500} />
            </label>
            <button disabled={busy}>Submit application</button>
          </form>
        ),
      )}
      {w && (
        <section>
          <h2>Applications</h2>
          {!queue.length && !error && <p>No pending requests.</p>}
          {queue.map((q) => (
            <div key={q.applicant}>
              <h3>{q.display_name}</h3>
              <p>{q.statement}</p>
              <div className="tools">
                {["approve", "decline"].map((outcome) => (
                  <button
                    disabled={busy}
                    key={outcome}
                    onClick={() => {
                      if (
                        confirm(
                          outcome + " application for " + q.display_name + "?",
                        )
                      )
                        void send("review_application", {
                          w,
                          person: q.applicant,
                          outcome,
                        });
                    }}
                  >
                    {outcome === "approve" ? "Approve" : "Decline"}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
