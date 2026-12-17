import { useState, type FormEvent } from "react";
import type { Client, Directory } from "./api";
import type { Room } from "./rooms";
import { localInstant } from "./dates";

export function FromPost({
  client,
  dir,
  room,
  root,
}: {
  client: Client;
  dir: Directory;
  room: Room;
  root: number;
}) {
  const [error, report] = useState(""),
    [busy, wait] = useState(false),
    [kind, choose] = useState("Tasks"),
    [created, done] = useState("");
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      data = new FormData(form),
      title = String(data.get("title")).trim(),
      raw = String(data.get("date") || ""),
      at_time = raw ? localInstant(raw) : null;
    if (!title || (raw && !at_time)) {
      report("Enter a title and valid local time.");
      return;
    }
    wait(true);
    report("");
    done("");
    const result = await client
      .from("channel_items")
      .insert({
        workspace_id: dir.space.id,
        author: dir.me.user_id,
        conversation_id: room.id,
        discussion_id: root,
        kind,
        title,
        at_time,
      });
    if (result.error)
      report("Could not link this thread. Check access and refresh.");
    else {
      form.reset();
      choose("Tasks");
      done("Added to " + kind + " in this conversation.");
    }
    wait(false);
  }
  return (
    <details className="new-item">
      <summary>Create task or event</summary>
      <p>
        Everyone in this conversation can see the item and its linked thread.
      </p>
      <form onSubmit={create}>
        <label>
          Item type
          <select value={kind} onChange={(e) => choose(e.target.value)}>
            <option>Tasks</option>
            <option>Events</option>
          </select>
        </label>
        <label>
          Linked item title
          <input name="title" maxLength={140} required />
        </label>
        <label>
          {kind === "Events" ? "Event starts" : "Task due (optional)"}
          <input
            type="datetime-local"
            name="date"
            required={kind === "Events"}
          />
        </label>
        <button disabled={busy}>Create linked item</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {created && <p role="status">{created}</p>}
    </details>
  );
}
export function Comments({
  client,
  item,
  room,
  discuss,
}: {
  client: Client;
  item: { id: string; discussion_id: number | null };
  room: Room;
  discuss: (channel: string, id: number) => void;
}) {
  const [busy, wait] = useState(false),
    [error, report] = useState("");
  async function start(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const initial_comment = String(
      new FormData(e.currentTarget).get("comment") || "",
    ).trim();
    if (!initial_comment) {
      report("Write a comment first.");
      return;
    }
    wait(true);
    report("");
    const result = await client.rpc("start_item_discussion", {
      item_id: item.id,
      initial_comment,
    });
    if (result.error)
      report(
        "Could not start a discussion. Refresh to check access or an existing thread.",
      );
    else discuss(room.id, result.data);
    wait(false);
  }
  if (item.discussion_id)
    return (
      <button
        className="quiet"
        onClick={() => discuss(room.id, item.discussion_id!)}
      >
        View discussion
      </button>
    );
  if (!room.writable) return null;
  return (
    <details>
      <summary>Start discussion</summary>
      <form onSubmit={start}>
        <p>
          The item title and your comment will be posted to this conversation.
          Replies stay in that thread.
        </p>
        <label>
          First comment
          <textarea name="comment" maxLength={3500} required />
        </label>
        <button disabled={busy}>Post to conversation</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
