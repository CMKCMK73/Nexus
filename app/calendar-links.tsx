import { useEffect, useState, type FormEvent } from "react";
import type { Client } from "./api";
import type { Room } from "./rooms";
import { calendarFile } from "./ical";

type Link = { channel: string | null; expires: string };
export function CalendarLinks({
  client,
  w,
  rooms,
  now,
}: {
  client: Client;
  w: string;
  rooms: Room[];
  now: number;
}) {
  const [enabled, enable] = useState(false),
    [message, report] = useState(""),
    [busy, wait] = useState(false),
    [link, set] = useState<Link | null>(null),
    [url, show] = useState(""),
    [target, choose] = useState("");
  const eligible = rooms.filter(
    (r) =>
      !r.direct &&
      !r.archived &&
      (!r.expires_at || Date.parse(r.expires_at) > now),
  );
  useEffect(() => {
    let alive = true;
    const init = async () => {
      const result = await client.rpc("configure_calendar", {
        w,
        c: null,
        operation: "status",
        hash_value: null,
      });
      if (!alive) return;
      if (result.error) {
        report("Unable to check existing subscriptions.");
        return;
      }
      set(result.data);
      const response = await fetch("/api/calendar", { cache: "no-store" });
      if (!response.ok) return;
      const settings = await response.json();
      if (alive) enable(settings.enabled === true);
    };
    void init().catch(() => {
      if (alive) report("Calendar subscriptions unavailable.");
    });
    return () => {
      alive = false;
    };
  }, [client, w]);
  async function download(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    wait(true);
    report("");
    try {
      let query = client
        .from("channel_items")
        .select("id,title,at_time,created_at", { count: "exact" })
        .eq("workspace_id", w)
        .eq("kind", "Events")
        .order("at_time");
      query = target
        ? query.eq("conversation_id", target)
        : query.is("conversation_id", null);
      const result = await query.limit(1000);
      if (result.error || result.count !== result.data.length) throw Error();
      if (!result.data.length) {
        report("No events for this calendar.");
        return;
      }
      const src = URL.createObjectURL(
        new Blob([calendarFile(result.data)], {
          type: "text/calendar;charset=utf-8",
        }),
      );
      const a = document.createElement("a");
      a.href = src;
      a.download = "nexus.ics";
      a.click();
      setTimeout(() => URL.revokeObjectURL(src), 30000);
      report("Downloaded " + result.data.length + " events.");
    } catch {
      report("Export unavailable. Check access and the 1,000-event limit.");
    } finally {
      wait(false);
    }
  }
  async function manage(operation: "revoke" | "replace") {
    if (busy) return;
    if (
      !confirm(
        operation === "revoke"
          ? "Disable this subscription link now?"
          : "Anyone with this private link can see the selected event titles and times. Replace any previous link?",
      )
    )
      return;
    wait(true);
    report("");
    show("");
    try {
      const hex = (bytes: Uint8Array) =>
        Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      const token = hex(crypto.getRandomValues(new Uint8Array(32)));
      const hash_value = hex(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(token),
          ),
        ),
      );
      const result = await client.rpc("configure_calendar", {
        w,
        c: target || null,
        operation,
        hash_value,
      });
      if (result.error) throw Error();
      set(result.data);
      if (operation === "replace")
        show(location.origin + "/api/calendar?feed=" + token);
      else report("Subscription revoked.");
    } catch {
      report(
        "Could not confirm the change. Reload to check your subscription.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <details
      className="new-item"
      onToggle={(e) => {
        if (!e.currentTarget.open) show("");
      }}
    >
      <summary>Calendar export</summary>
      <p>
        Export one calendar with event titles and start times only. Keep the
        file private. Copies stay on your device after changes to access.
      </p>
      <form onSubmit={download}>
        <label>
          Calendar to export
          <select
            value={target}
            onChange={(e) => {
              choose(e.target.value);
              show("");
              report("");
            }}
          >
            <option value="">Personal events</option>
            {eligible.map((r) => (
              <option value={r.id} key={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <button disabled={busy}>Download ICS</button>
      </form>
      {enabled && (
        <>
          <p>
            One private subscription per workspace. Links expire after 90 days
            and show events from the last 30 days through the next year.
            Calendar apps may retain copies after revocation.
          </p>
          <button
            className="outline"
            disabled={busy}
            onClick={() => manage("replace")}
          >
            {link ? "Replace subscription" : "Create subscription"}
          </button>
        </>
      )}
      {link && (
        <>
          <p>
            {link.channel
              ? (eligible.find((r) => r.id === link.channel)?.name ??
                "Channel unavailable")
              : "Personal events"}{" "}
            · Expires {new Date(link.expires).toLocaleDateString()}
          </p>
          <button
            className="quiet"
            disabled={busy}
            onClick={() => manage("revoke")}
          >
            Revoke subscription
          </button>
        </>
      )}
      {url && (
        <div>
          <p>Copy before closing this panel.</p>
          <button
            onClick={() =>
              navigator.clipboard.writeText(url).then(
                () => report("Private link copied."),
                () => report("Clipboard unavailable."),
              )
            }
          >
            Copy private link
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  );
}
