import { useState, useRef } from "react";
import type { Client, Directory } from "./api";
import type { Room } from "./rooms";
import { power } from "./model";

type Row = { person: string; outcome: string; recorded_at: string };
export function Attendance({
  client,
  dir,
  room,
  event,
}: {
  client: Client;
  dir: Directory;
  room: Room;
  event: { id: string; author: string };
}) {
  const [ready, loaded] = useState(false);
  const [rows, list] = useState<Row[]>([]),
    [busy, wait] = useState(false),
    [error, report] = useState(""),
    [query, filter] = useState("");
  const revision = useRef(0);
  const manager = event.author === dir.me.user_id || power(dir.me) >= 2;
  const members = dir.members.filter(
    (m) =>
      m.status === "active" &&
      (!room.private || room.people?.includes(m.user_id)),
  );
  const visible = members.filter((m) =>
    m.display_name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  async function read() {
    const n = ++revision.current;
    const result = await client
      .from("attendance")
      .select("person,outcome,recorded_at")
      .eq("event_id", event.id);
    if (n !== revision.current) return;
    if (result.error) {
      loaded(false);
      list([]);
      report("Attendance unavailable.");
      return;
    }
    list(result.data ?? []);
    loaded(true);
  }
  async function record(member_id: string, mark: string) {
    if (busy) return;
    wait(true);
    report("");
    const result = await client.rpc("record_attendance", {
      e: event.id,
      member_id,
      mark: mark || null,
    });
    if (result.error)
      report("Could not save attendance. Check your permissions.");
    await read();
    wait(false);
  }
  const mine = rows.find((r) => r.person === dir.me.user_id);
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) void read();
      }}
    >
      <summary>{manager ? "Attendance" : "My attendance"}</summary>
      {error && <p role="alert">{error}</p>}
      {!ready ? null : manager ? (
        <>
          <p>
            Visible to this event’s organizer, authorized administrators and
            each person for their own record.
          </p>
          <label>
            Find attendee
            <input
              type="search"
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
          </label>
          {visible.map((m) => (
            <label key={m.user_id}>
              {m.display_name}
              <select
                aria-label={"Attendance for " + m.display_name}
                disabled={!room.writable || busy}
                value={rows.find((r) => r.person === m.user_id)?.outcome ?? ""}
                onChange={(e) => void record(m.user_id, e.target.value)}
              >
                <option value="">Unmarked</option>
                {["Present", "Late", "Absent", "Excused"].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          ))}
          {!visible.length && <p>No matches.</p>}
        </>
      ) : (
        <p>
          {mine
            ? mine.outcome + " · " + new Date(mine.recorded_at).toLocaleString()
            : "Unmarked"}
        </p>
      )}
      <button
        className="quiet"
        disabled={busy}
        onClick={() => {
          report("");
          void read();
        }}
      >
        Refresh attendance
      </button>
    </details>
  );
}
