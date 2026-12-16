import { useState } from "react";
import { Settings } from "lucide-react";
import type { Client, Directory } from "./api";
export type Room = {
  id: string;
  name: string;
  private: boolean;
  unread: boolean;
  direct: boolean;
  people: string[] | null;
  manager: boolean;
  writable: boolean;
  muted: boolean;
  favorite: boolean;
  archived: boolean;
  announcements: boolean;
  expires_at: string | null;
  position_index: number;
  category: string;
  description: string;
};
export function SettingsPanel({
  room,
  client,
  dir,
  sync,
}: {
  room: Room;
  client: Client;
  dir: Directory;
  sync: () => Promise<void>;
}) {
  const [open, toggle] = useState(false),
    [error, report] = useState(""),
    [pending, wait] = useState(false);
  const [creator, setCreator] = useState("");
  const [posting, setPosting] = useState<string[]>([]);
  const [limited, limit] = useState(false);
  async function settings() {
    if (open) {
      toggle(false);
      return;
    }
    report("");
    if (room.manager) {
      wait(true);
      const [{ data, error }, channel] = await Promise.all([
        client
          .from("channel_posters")
          .select("role_id")
          .eq("conversation_id", room.id),
        client
          .from("conversations")
          .select("creator")
          .eq("id", room.id)
          .single(),
      ]);
      wait(false);
      if (error || channel.error) {
        report("Cannot load posting permissions. Try again.");
        return;
      }
      setCreator(channel.data.creator);
      setPosting(data.map((row) => row.role_id));
      limit(room.announcements);
    }
    toggle(true);
  }
  async function submit(request: PromiseLike<{ error: unknown }>) {
    wait(true);
    report("");
    const result = await request;
    if (result.error) report("Change failed. Check your access and settings.");
    else {
      await sync();
      toggle(false);
    }
    wait(false);
  }
  function prefer(favorite: boolean, muted: boolean) {
    void submit(
      client.from("room_preferences").upsert({
        workspace_id: dir.space.id,
        conversation_id: room.id,
        user_id: dir.me.user_id,
        favorite,
        muted,
      }),
    );
  }
  const expiry = room.expires_at ? new Date(room.expires_at) : null;
  return (
    <>
      <button
        className="quiet"
        aria-expanded={open}
        aria-label="Conversation details"
        disabled={pending}
        onClick={settings}
      >
        <Settings />
      </button>
      {!open && error && <div role="alert">{error}</div>}
      {open && (
        <section className="room-panel" aria-label="Details">
          <button className="quiet" onClick={() => toggle(false)}>
            Close details
          </button>
          <h2>{room.name}</h2>
          <p>{room.description}</p>
          <p>
            {room.private ? "Private" : "Workspace"}
            {room.announcements ? " · Announcements" : ""}
            {expiry ? " · Closes " + expiry.toLocaleString() : ""}
          </p>
          <div className="tools">
            <button
              disabled={pending}
              className="outline"
              onClick={() => prefer(!room.favorite, room.muted)}
            >
              {room.favorite ? "Unfavorite" : "Favorite"}
            </button>
            <button
              disabled={pending}
              className="outline"
              onClick={() => prefer(room.favorite, !room.muted)}
            >
              {room.muted ? "Unmute" : "Mute"}
            </button>
          </div>
          <details>
            <summary>Members</summary>
            {dir.members
              .filter(
                (m) =>
                  m.status === "active" &&
                  (!room.private || room.people?.includes(m.user_id)),
              )
              .map((m) => (
                <p key={m.user_id}>{m.display_name}</p>
              ))}
          </details>
          {room.manager && room.private && (
            <details>
              <summary>Manage channel access</summary>
              {dir.members
                .filter(
                  (m) =>
                    m.status === "active" &&
                    m.user_id !== dir.me.user_id &&
                    m.user_id !== creator,
                )
                .map((m) => {
                  const include = !room.people?.includes(m.user_id);
                  return (
                    <button
                      key={m.user_id}
                      disabled={pending}
                      className="outline"
                      onClick={() => {
                        if (
                          confirm(
                            (include
                              ? "Grant channel history access to "
                              : "Remove access for ") +
                              m.display_name +
                              "?",
                          )
                        )
                          void submit(
                            client.rpc("set_participant", {
                              c: room.id,
                              person: m.user_id,
                              include,
                            }),
                          );
                      }}
                    >
                      {include ? "Add" : "Remove"} {m.display_name}
                    </button>
                  );
                })}
            </details>
          )}
          {room.manager && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const end = String(data.get("end"));
                void submit(
                  client.rpc("update_channel", {
                    posters: data.getAll("poster"),
                    c: room.id,
                    title: data.get("name"),
                    section: data.get("category"),
                    details: data.get("description"),
                    closed: data.has("archived"),
                    limited: data.has("limited"),
                    until_time: end ? new Date(end).toISOString() : null,
                    ordering: Number(data.get("position")),
                  }),
                );
              }}
            >
              <label>
                Name
                <input
                  name="name"
                  required
                  maxLength={60}
                  defaultValue={room.name}
                />
              </label>
              <label>
                Description
                <input
                  name="description"
                  maxLength={300}
                  defaultValue={room.description}
                />
              </label>
              <label>
                Category
                <input
                  name="category"
                  maxLength={50}
                  defaultValue={room.category}
                />
              </label>
              <label>
                Order
                <input
                  type="number"
                  name="position"
                  min={0}
                  max={9999}
                  defaultValue={room.position_index}
                />
              </label>
              <label>
                Close posting at
                <input
                  type="datetime-local"
                  name="end"
                  defaultValue={
                    expiry
                      ? new Date(+expiry - expiry.getTimezoneOffset() * 60000)
                          .toISOString()
                          .slice(0, 16)
                      : ""
                  }
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  name="limited"
                  checked={limited}
                  onChange={(e) => limit(e.target.checked)}
                />
                Restrict posting
              </label>
              {limited && (
                <fieldset>
                  <legend>Who can post</legend>
                  <p>
                    Administrators and the creator can always post while open.
                    Choose additional roles.
                  </p>
                  {dir.roles
                    .filter((r) => !["admin", "owner"].includes(r.kind))
                    .map((r) => (
                      <label className="check" key={r.id}>
                        <input
                          type="checkbox"
                          name="poster"
                          value={r.id}
                          defaultChecked={posting.includes(r.id)}
                        />
                        {r.name}
                      </label>
                    ))}
                </fieldset>
              )}
              <label className="check">
                <input
                  type="checkbox"
                  name="archived"
                  defaultChecked={room.archived}
                />
                Archived
              </label>
              <button disabled={pending}>Save channel</button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
        </section>
      )}
    </>
  );
}
