import { useCallback, useEffect, useRef, useState } from "react";
import type { Client } from "./api";
type Link = { id: string; title: string; done: boolean; linked: boolean };
export function Dependencies({
  item,
  enabled,
  load,
  client,
}: {
  item: { id: string; revision: number; prerequisites: string[] };
  enabled: boolean;
  load: () => Promise<void>;
  client: Client;
}) {
  const [open, expand] = useState(false),
    [query, filter] = useState(""),
    [rows, list] = useState<Link[]>([]),
    [busy, wait] = useState(false),
    [error, report] = useState("");
  const seq = useRef(0);
  const invalidate = useCallback(() => {
    seq.current++;
  }, []);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    const result = await client.rpc("task_dependencies", {
      task_id: item.id,
      phrase: query,
    });
    if (seq.current !== n) return;
    if (result.error) report("Could not check prerequisites.");
    list(result.data ?? []);
  }, [client, item.id, query]);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => void refresh(), 150);
    return () => {
      clearTimeout(timer);
      invalidate();
    };
  }, [open, refresh, item, invalidate]);
  async function toggle(row: Link) {
    if (busy) return;
    wait(true);
    report("");
    const prerequisites = row.linked
      ? item.prerequisites.filter((p) => p !== row.id)
      : [...item.prerequisites, row.id];
    const result = await client
      .from("channel_items")
      .update({ prerequisites })
      .eq("id", item.id)
      .eq("revision", item.revision)
      .select("id")
      .single();
    if (result.error)
      report(
        result.error.message.includes("Incomplete prerequisite")
          ? "Reopen this task before linking unfinished work."
          : "Could not change prerequisites. Review the current task and permissions.",
      );
    await load();
    await refresh();
    wait(false);
  }
  if (!enabled && !item.prerequisites.length) return null;
  return (
    <details onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>Prerequisites ({item.prerequisites.length})</summary>
      {open && (
        <>
          {enabled && (
            <>
              <p>
                Choose up to 12 older tasks with the same audience. Finish them
                before marking this task done.
              </p>
              <label>
                Find earlier tasks
                <input
                  type="search"
                  value={query}
                  onChange={(e) => filter(e.target.value)}
                  maxLength={140}
                />
              </label>
            </>
          )}
          {rows
            .filter((r) => enabled || r.linked)
            .map((r) => (
              <label key={r.id} className="check">
                <input
                  type="checkbox"
                  aria-label={"Require " + r.title}
                  disabled={
                    busy ||
                    !enabled ||
                    (!r.linked && item.prerequisites.length >= 12)
                  }
                  checked={item.prerequisites.includes(r.id)}
                  onChange={() => toggle(r)}
                />
                {r.title} · {r.done ? "Done" : "Unfinished"}
              </label>
            ))}
          {rows.length === 50 && (
            <p>Showing 50 tasks. Narrow the search for more.</p>
          )}
          {!rows.length && !error && <small>No matching earlier tasks.</small>}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </details>
  );
}
