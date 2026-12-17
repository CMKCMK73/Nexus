import { useState, type FormEvent } from "react";
import type { Client } from "./api";
import { localInstant } from "./dates";
export type Meeting = {
  id: string;
  proposed_by: string;
  starts_at: string;
  minutes: number;
  status: string;
};
export function Appointment({
  client,
  me,
  entry,
  meetings,
  load,
  writable,
}: {
  client: Client;
  me: string;
  entry: string;
  meetings: Meeting[];
  load: () => Promise<void>;
  writable: boolean;
}) {
  const [busy, wait] = useState(false),
    [error, report] = useState("");
  const current = meetings.find((m) => m.status !== "Cancelled");
  async function save(action: string, e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    if (busy) return;
    const form = e ? new FormData(e.currentTarget) : null;
    const proposed = form ? localInstant(String(form.get("starts"))) : null;
    if (form && !proposed) {
      report("Choose a valid local time.");
      return;
    }
    if (
      action === "cancel" &&
      !confirm("Cancel this session and remove its calendar entries?")
    )
      return;
    wait(true);
    report("");
    const result = await client.rpc("coaching_session", {
      entry_id: entry,
      action,
      session_key: current?.id ?? null,
      proposed,
      duration: form ? Number(form.get("minutes")) : null,
    });
    if (result.error)
      report(
        result.error.message.includes("Session conflict")
          ? "This overlaps another coaching session. Choose another time."
          : "Could not update the session. Choose a future date within one year and check access.",
      );
    await load();
    wait(false);
  }
  return (
    <details>
      <summary>Appointment{current ? " · " + current.status : ""}</summary>
      {current ? (
        <>
          <p>
            {new Date(current.starts_at).toLocaleString()} · {current.minutes}{" "}
            minutes
          </p>
          {current.status === "Proposed" ? (
            current.proposed_by === me ? (
              <p>Waiting for the other person to confirm.</p>
            ) : (
              writable && (
                <button disabled={busy} onClick={() => save("confirm")}>
                  Confirm appointment
                </button>
              )
            )
          ) : (
            <p>Added to both personal calendars.</p>
          )}
          <button
            className="quiet"
            disabled={busy}
            onClick={() => save("cancel")}
          >
            Cancel appointment
          </button>
        </>
      ) : (
        writable && (
          <form onSubmit={(e) => save("propose", e)}>
            <label>
              Appointment time
              <input name="starts" type="datetime-local" required />
            </label>
            <label>
              Minutes
              <select name="minutes" defaultValue="30">
                {[15, 30, 45, 60].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <p>
              After confirmation, both personal calendars show the session time
              and duration. Private notes stay here.
            </p>
            <button disabled={busy}>Propose appointment</button>
          </form>
        )
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
export const criteria = [
  "Organization",
  "Evidence",
  "Delivery",
  "Audience engagement",
];
export function Rubric() {
  return (
    <details>
      <summary>Optional rubric</summary>
      {criteria.map((name) => (
        <label key={name}>
          {name}
          <select name={name}>
            <option value="">Not assessed</option>
            {["Developing", "Consistent", "Strong"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      ))}
    </details>
  );
}
