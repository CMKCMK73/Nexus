import { useState, type FormEvent } from "react";
import type { Client } from "./api";
type Task = {
  id: string;
  revision: number;
  steps: string[];
  labels: string[];
  completed_steps: number[];
};
export function taskDetails(data: FormData) {
  const steps = String(data.get("steps") ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const labels = String(data.get("labels") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return { steps, labels };
}
export function StepFields({ task }: { task?: Task }) {
  return (
    <>
      <label>
        Checklist, one step per line
        <textarea
          name="steps"
          maxLength={5700}
          defaultValue={task?.steps.join("\n")}
        />
      </label>
      <small>Up to 40 steps of 140 characters each.</small>
      <label>
        Labels, separated by commas
        <input
          name="labels"
          maxLength={350}
          defaultValue={task?.labels.join(", ")}
        />
      </label>
      <small>Up to 10 unique labels of 32 characters each.</small>
    </>
  );
}
export function Steps({
  item,
  enabled,
  client,
  load,
}: {
  item: Task;
  enabled: boolean;
  client: Client;
  load: () => Promise<void>;
}) {
  const [busy, wait] = useState(false),
    [message, report] = useState(""),
    [edit, choose] = useState<Task | null>(null);
  const completed = item.completed_steps;
  async function update(values: Partial<Task>, revision: number) {
    if (busy) return;
    wait(true);
    report("");
    const result = await client
      .from("channel_items")
      .update(values)
      .eq("id", item.id)
      .eq("revision", revision)
      .select("id")
      .single();
    if (result.error)
      report(
        result.error.message.includes("Invalid task details")
          ? "Check the step and label limits. Labels must be unique."
          : "Details changed or unavailable. Reopen the editor to use the latest version.",
      );
    else choose(null);
    await load();
    wait(false);
  }
  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!edit) return;
    const values = taskDetails(new FormData(e.currentTarget));
    const done = edit.completed_steps.map((i) => edit.steps[i - 1]);
    const completed_steps: number[] = [];
    values.steps.forEach((step, i) => {
      const index = done.indexOf(step);
      if (index !== -1) {
        done.splice(index, 1);
        completed_steps.push(i + 1);
      }
    });
    void update({ ...values, completed_steps }, edit.revision);
  }
  return (
    <>
      {!!item.labels.length && <small>{item.labels.join(" · ")}</small>}
      {(enabled || !!item.steps.length) && (
        <details>
          <summary>
            {item.steps.length
              ? "Checklist · " + completed.length + " of " + item.steps.length
              : "Checklist and labels"}
          </summary>
          {!!item.steps.length && (
            <progress
              aria-label="Checklist progress"
              max={item.steps.length}
              value={completed.length}
            />
          )}
          {item.steps.map((step, i) => (
            <label key={i} className="check">
              <input
                type="checkbox"
                checked={completed.includes(i + 1)}
                disabled={!!edit || busy || !enabled}
                onChange={(e) =>
                  update(
                    {
                      completed_steps: e.target.checked
                        ? [...completed, i + 1]
                        : completed.filter((n) => n !== i + 1),
                    },
                    item.revision,
                  )
                }
              />
              {step}
            </label>
          ))}
          {enabled &&
            (edit ? (
              <form onSubmit={apply}>
                <StepFields task={edit} />
                <small>Renaming a step clears its check mark.</small>
                <button disabled={busy}>Save checklist</button>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    choose(null);
                    report("");
                  }}
                >
                  Cancel
                </button>
              </form>
            ) : (
              <button
                className="quiet"
                disabled={busy}
                onClick={() => choose(item)}
              >
                Edit checklist and labels
              </button>
            ))}
          {message && <p role="alert">{message}</p>}
        </details>
      )}
    </>
  );
}
