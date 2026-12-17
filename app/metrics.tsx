import { useState, useCallback, useEffect, useRef } from "react";
import type { Client } from "./api";

const names = {
  members: "Active memberships",
  pending: "Pending memberships",
  channels: "Workspace-wide channels",
  messages: "Messages including replies",
  contributors: "Unique senders",
  replies: "Thread replies",
  tasks: "Tasks created",
  events: "Events created",
};
type Stats = Record<keyof typeof names, number> & {
  days: number;
  as_of: string;
};
export function Metrics({ client, w }: { client: Client; w: string }) {
  const [days, range] = useState(7),
    [data, set] = useState<Stats | null>(null),
    [error, report] = useState(false);
  const ticket = useRef(0);
  const load = useCallback(async () => {
    const n = ++ticket.current;
    const result = await client.rpc("workspace_activity", { w, days });
    if (n !== ticket.current) return;
    set(result.error ? null : result.data);
    report(!!result.error);
  }, [client, w, days]);
  useEffect(() => {
    const sync = () => void load();
    queueMicrotask(sync);
    window.addEventListener("nexus-access", sync);
    return () => window.removeEventListener("nexus-access", sync);
  }, [load]);
  return (
    <section className="metrics">
      <h2>Workspace activity</h2>
      <div className="tools">
        <select
          aria-label="Activity period"
          value={days}
          onChange={(e) => {
            range(Number(e.target.value));
            set(null);
            report(false);
          }}
        >
          {[7, 30, 90].map((n) => (
            <option key={n} value={n}>
              Last {n} days
            </option>
          ))}
        </select>
        <button className="outline" onClick={() => void load()}>
          Refresh activity
        </button>
      </div>
      {error ? (
        <p role="alert">Activity unavailable. Refresh to retry.</p>
      ) : data && data.days === days ? (
        <>
          <p>
            Membership and channel counts are current. Activity covers the last{" "}
            {days} days in channels open to the whole workspace. Excludes
            deleted messages, private channels, direct messages and personal
            items.
          </p>
          <dl>
            {(Object.keys(names) as (keyof typeof names)[]).map((k) => (
              <div key={k}>
                <dt>{names[k]}</dt>
                <dd>{data[k].toLocaleString()}</dd>
              </div>
            ))}
          </dl>
          <small>Updated {new Date(data.as_of).toLocaleString()}</small>
        </>
      ) : (
        <p>Loading activity…</p>
      )}
      <details>
        <summary>Data availability</summary>
        <p>
          Visits are not collected. Provider storage, database size, network
          usage and realtime quotas are unavailable in this view.
        </p>
      </details>
    </section>
  );
}
