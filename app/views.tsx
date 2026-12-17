import { Tournament } from "./tournament";
import { Coaching } from "./coaching";
import { Season } from "./season";
import { useState } from "react";
import type { Client, Directory } from "./api";
import type { Room } from "./rooms";
import { Board } from "./items";
type Props = { room: Room; dir: Directory; client: Client };
export function Views({
  room,
  dir,
  client,
  category,
  choose,
  discuss,
  sync,
}: Props & {
  sync: () => Promise<void>;
  discuss: (channel: string, id: number) => void;
  category: string;
  choose: (next: string) => void;
}) {
  const key = "tabs:" + dir.me.user_id + ":" + room.id;
  const [hidden, hide] = useState<string[]>(() =>
    JSON.parse(localStorage.getItem(key) || "[]"),
  );
  const tabs = [
    ["all", "Messages"],
    ["resources", "Resources"],
    ["Tasks", "Tasks"],
    ...(room.private && room.category === "Teams"
      ? [
          ["Research", "Research"],
          ["Season", "Season"],
          ["Coaching", "Coaching"],
          ["Tournament", "Tournament"],
        ]
      : []),
    ["Events", "Events"],
    ["pin", "Pins"],
    ["Members", "Members"],
  ];
  return (
    <>
      <div className="tabscroll" role="group" aria-label="Channel tabs">
        <select
          aria-label="Channel view"
          value={["mentions", "saved"].includes(category) ? "all" : category}
          onChange={(e) => choose(e.target.value)}
        >
          {tabs
            .filter(([id]) => !hidden.includes(id) || id === category)
            .map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          <option value="Customize">Configure tabs</option>
        </select>
        {tabs
          .filter(([id]) => !hidden.includes(id))
          .map(([id, label]) => (
            <button
              className="quiet"
              key={id}
              aria-pressed={category === id}
              onClick={() => choose(id)}
            >
              {label}
            </button>
          ))}
        <button
          className="quiet"
          aria-label="Configure tabs"
          onClick={() => choose("Customize")}
        >
          •••
        </button>
      </div>
      {category === "Coaching" && <Coaching {...{ room, dir, client }} />}
      {category === "Tournament" && (
        <Tournament {...{ room, client, choose }} />
      )}
      {category === "Season" && <Season {...{ room, dir, client, sync }} />}
      {category === "Customize" && (
        <section className="channelBoard">
          <h2>Visible tabs</h2>
          {tabs.slice(1).map(([id, label]) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={!hidden.includes(id)}
                onChange={(e) => {
                  const next = e.target.checked
                    ? hidden.filter((t) => t !== id)
                    : [...hidden, id];
                  hide(next);
                  localStorage.setItem(key, JSON.stringify(next));
                }}
              />
              {label}
            </label>
          ))}
        </section>
      )}
      {category === "Members" && (
        <section className="channelBoard">
          <h2>Members</h2>
          {dir.members
            .filter(
              (m) =>
                m.status === "active" &&
                (!room.private || room.people?.includes(m.user_id)),
            )
            .map((m) => (
              <p className="item" key={m.user_id}>
                {m.display_name}
              </p>
            ))}
        </section>
      )}
      {["Tasks", "Events", "Research"].includes(category) && (
        <Board
          discuss={discuss}
          key={category}
          {...{ room, dir, client }}
          research={category === "Research"}
          kind={category === "Research" ? "Tasks" : category}
        />
      )}
    </>
  );
}
