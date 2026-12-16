import { useState } from "react";
import type { Client, Directory } from "./api";

export function Receipt({
  client,
  dir,
  message,
}: {
  client: Client;
  dir: Directory;
  message: { id: number; version: number; sender: string };
}) {
  const [rows, list] = useState<{ person: string; received: string }[] | null>(
      null,
    ),
    [busy, wait] = useState(false),
    [error, report] = useState("");
  const sender = message.sender === dir.me.user_id;
  async function load(accept: boolean) {
    if (busy) return;
    wait(true);
    report("");
    const result = await client.rpc("announcement_receipts", {
      post_id: message.id,
      expected: message.version,
      accept,
    });
    if (result.error) {
      report("Could not verify this version. Refresh the conversation.");
      list(null);
    } else list(result.data);
    wait(false);
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) void load(false);
      }}
    >
      <summary>Announcement acknowledgments</summary>
      {error && <p role="alert">{error}</p>}
      {sender && (
        <button className="quiet" disabled={busy} onClick={() => load(false)}>
          Refresh acknowledgments
        </button>
      )}
      {rows &&
        (sender ? (
          <>
            <p>{rows.length} acknowledged this version.</p>
            {rows.map((r) => (
              <div key={r.person}>
                {dir.members.find((m) => m.user_id === r.person)
                  ?.display_name ?? "Former member"}{" "}
                · {new Date(r.received).toLocaleString()}
              </div>
            ))}
          </>
        ) : rows.length ? (
          <p role="status">
            Acknowledged on {new Date(rows[0].received).toLocaleString()}
          </p>
        ) : (
          <>
            <p>
              The sender will see your name and the time you acknowledged this
              version.
            </p>
            <button disabled={busy} onClick={() => load(true)}>
              Acknowledge announcement
            </button>
          </>
        ))}
    </details>
  );
}
