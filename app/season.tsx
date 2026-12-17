import { useState, useEffect, type FormEvent } from "react";
import type { Client, Directory } from "./api";
import type { Room } from "./rooms";
export function Season({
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
  const [label, set] = useState<string | null>(null),
    [busy, wait] = useState(false),
    [next, start] = useState(false),
    [note, report] = useState("");
  useEffect(() => {
    let live = true;
    void client
      .from("conversations")
      .select("season")
      .eq("id", room.id)
      .single()
      .then((result) => {
        if (live) {
          if (result.error) report("Season unavailable.");
          else set(result.data.season ?? "");
        }
      });
    return () => {
      live = false;
    };
  }, [client, room.id, room.archived]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget),
      people = data.getAll("member"),
      title = String(data.get("title") ?? "").trim();
    if (
      !room.archived &&
      (!label?.trim() || (next && (!title || !people.length)))
    ) {
      report(
        "Name the season and select at least one teammate if creating a new team.",
      );
      return;
    }
    if (
      !confirm(
        room.archived
          ? "Restore posting for this team?"
          : "Archive this team and stop new posts? Existing members retain access to its history.",
      )
    )
      return;
    wait(true);
    report("");
    const result = await client.rpc("team_season", {
      c: room.id,
      label,
      closing: !room.archived,
      next_title: title,
      people,
    });
    if (result.error)
      report(
        "Could not change the season. Check your access and choose an unused team name.",
      );
    else {
      start(false);
      await sync();
      report(
        result.data
          ? "New private team created. The previous season is archived."
          : room.archived
            ? "Team restored."
            : "Season archived.",
      );
    }
    wait(false);
  }
  return (
    <section className="channelBoard">
      <h2>{room.archived ? "Archived season" : "Team season"}</h2>
      <p>
        {room.name}
        {label ? " · " + label : ""}
      </p>
      <p>
        Archiving keeps the original roster, messages, tasks and resources
        together. A new team starts with an empty history.
      </p>
      {room.manager && label !== null && (
        <form onSubmit={save}>
          {!room.archived && (
            <>
              <label>
                Season name
                <input
                  value={label}
                  onChange={(e) => set(e.target.value)}
                  maxLength={60}
                  placeholder="2026–27"
                  required
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={next}
                  onChange={(e) => start(e.target.checked)}
                />
                Start a new private team
              </label>
              {next && (
                <>
                  <label>
                    New team name
                    <input name="title" maxLength={60} required />
                  </label>
                  <fieldset>
                    <legend>New roster including you</legend>
                    {dir.members
                      .filter(
                        (m) =>
                          m.status === "active" && m.user_id !== dir.me.user_id,
                      )
                      .map((m) => (
                        <label className="check" key={m.user_id}>
                          <input
                            name="member"
                            type="checkbox"
                            value={m.user_id}
                          />
                          {m.display_name}
                        </label>
                      ))}
                  </fieldset>
                </>
              )}
            </>
          )}
          <button disabled={busy}>
            {room.archived
              ? "Restore team"
              : next
                ? "Archive and start new team"
                : "Archive season"}
          </button>
        </form>
      )}
      {note && <p role="status">{note}</p>}
    </section>
  );
}
