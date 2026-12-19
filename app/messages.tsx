import { Report } from "./moderation";
import { ChatCard, PostCard, type Cards } from "./chat-cards";
import { TeamTemplate } from "./team-template";
import { FromPost } from "./item-thread";
import { Receipt } from "./receipt";
import { useDraft } from "./draft";
import { Views } from "./views";
import { Share, DriveLink } from "./references";
import { useActivity, tags, formatTags } from "./activity";
import { Schedule } from "./schedule";
import { Body, Format } from "./rich";
import {
  useEffectEvent,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import {
  SmilePlus,
  MessageCircle,
  Bookmark,
  Pin,
  Search,
  Hash,
  Lock,
  Send,
  Plus,
  ArrowLeft,
} from "lucide-react";
import type { Client, Directory } from "./api";
import { allowed } from "./model";
import { SettingsPanel, type Room } from "./rooms";
type Message = Cards & {
  version: number;
  edited_at: string | null;
  removed: boolean;
  unread: number;
  parent_id: number | null;
  replies: number;
  reactions: { emoji: string; total: number; mine: boolean }[];
  saved: boolean;
  pinned: boolean;
  id: number;
  sender: string;
  body: string;
  created_at: string;
};
type Props = { client: Client; dir: Directory };
export type Discussion = { channel: string; root: number | null };
export function Messages({
  client,
  dir,
  discussion,
}: Props & { discussion?: Discussion }) {
  const [startingRoot, setRoot] = useState(discussion?.root ?? null);
  const [loaded, setLoaded] = useState(false);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [active, setActive] = useState(discussion?.channel ?? "");
  function open(id: string) {
    setRoot(null);
    setActive(id);
  }
  const [error, report] = useState(""),
    [creating, create] = useState(false),
    [restricted, restrict] = useState(false);
  const [busy, setBusy] = useState(false),
    [connected, live] = useState(false);
  const [revision, update] = useState(0);
  const w = dir.space.id;
  const [team, setTeam] = useState(false);
  const [direct, startDirect] = useState(false);
  const current = rooms.find((r) => r.id === active);
  const sequence = useRef(0);
  const sync = useCallback(async () => {
    const ticket = ++sequence.current;
    const { data, error } = await client.rpc("rooms", { w });
    if (ticket !== sequence.current) return;
    if (error) {
      report("Unable to refresh channels.");
      return;
    }
    setLoaded(true);
    setRooms(
      data.map((room: Room) =>
        room.direct
          ? {
              ...room,
              name:
                room.people
                  ?.filter((id) => id !== dir.me.user_id)
                  .map(
                    (id) =>
                      dir.members.find((m) => m.user_id === id)?.display_name ||
                      "Former member",
                  )
                  .join(", ") || "Private conversation",
            }
          : room,
      ),
    );
    report("");
  }, [client, w, dir.members, dir.me.user_id]);
  const receive = useEffectEvent((id: string) => {
    if (id === active) update((n) => n + 1);
    else void sync();
  });
  useEffect(() => {
    let stopped = false;
    const reconcile = () => {
      void sync();
      update((n) => n + 1);
    };
    const channel = client
      .channel("rooms-" + w + crypto.randomUUID())
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
          filter: "workspace_id=eq." + w,
        },
        ({ new: row }) => {
          if (!stopped && "conversation_id" in row)
            receive(row.conversation_id);
        },
      )
      .subscribe((status) => {
        if (stopped) return;
        live(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") reconcile();
      });
    queueMicrotask(() => void sync());
    window.addEventListener("online", reconcile);
    window.addEventListener("focus", reconcile);
    const timer = setInterval(() => {
      if (!document.hidden) reconcile();
    }, 45000);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("online", reconcile);
      window.removeEventListener("focus", reconcile);
      void client.removeChannel(channel);
    };
  }, [client, w, sync]);
  return (
    <div className="chat" data-open={!!current || creating}>
      <section className="channels">
        <h1>Messages</h1>
        {allowed(dir.me, "channels") && (
          <button
            className="outline"
            onClick={() => {
              setTeam(false);
              startDirect(false);
              create(true);
              open("");
              restrict(false);
            }}
          >
            <Plus />
            New channel
          </button>
        )}
        <button
          className="quiet"
          onClick={() => {
            create(true);
            setTeam(false);
            startDirect(true);
            restrict(true);
            open("");
          }}
        >
          <Plus />
          Direct message
        </button>
        {rooms.map((room, index) => (
          <div key={room.id}>
            {(!index ||
              room.category !== rooms[index - 1].category ||
              room.archived !== rooms[index - 1].archived ||
              room.favorite !== rooms[index - 1].favorite) && (
              <small>
                {room.archived
                  ? "Archived"
                  : room.favorite
                    ? "Favorites"
                    : room.category}
              </small>
            )}
            <button
              key={room.id}
              className="quiet"
              aria-current={active === room.id ? "page" : undefined}
              onClick={() => {
                open(room.id);
                create(false);
              }}
            >
              {room.private ? <Lock /> : <Hash />}
              {room.name}
              {room.muted ? (
                <small>Muted</small>
              ) : (
                room.unread && <small>Unread</small>
              )}
            </button>
          </div>
        ))}
        {!rooms.length && <p>No channels available.</p>}
        {error && <button onClick={sync}>{error} Retry</button>}
      </section>
      {creating ? (
        <article>
          <button className="quiet" onClick={() => create(false)}>
            <ArrowLeft />
            Channels
          </button>
          <h2>{direct ? "Direct message" : "New channel"}</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const data = new FormData(e.currentTarget);
              if (team && !data.has("person")) {
                report("Choose at least one other team member.");
                setBusy(false);
                return;
              }
              const result = direct
                ? await client.rpc("direct", {
                    w,
                    people: data.getAll("person"),
                  })
                : team
                  ? await client.rpc("create_team", {
                      template: data.get("template"),
                      starters: data.getAll("starter"),
                      w,
                      title: data.get("title"),
                      people: data.getAll("person"),
                    })
                  : await client.rpc("new_channel", {
                      w,
                      title: data.get("title"),
                      restricted,
                      people: data.getAll("person"),
                    });
              setBusy(false);
              if (result.error) {
                report(
                  direct
                    ? "Choose 1–11 other verified adults."
                    : "Could not create channel. Check name and access.",
                );
                return;
              }
              await sync();
              create(false);
              open(result.data);
            }}
          >
            {!direct ? (
              <>
                <label>
                  Channel name
                  <input name="title" required maxLength={60} />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={restricted}
                    disabled={team}
                    onChange={(e) => restrict(e.target.checked)}
                  />
                  Private channel
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={team}
                    onChange={(e) => {
                      setTeam(e.target.checked);
                      if (e.target.checked) restrict(true);
                    }}
                  />
                  Team channel
                </label>
                {team && <TeamTemplate />}
              </>
            ) : (
              <p>
                Choose up to eleven active, verified adults. Only participants
                can see the conversation.
              </p>
            )}
            {restricted && (
              <fieldset>
                <legend>Include members</legend>
                {dir.members
                  .filter(
                    (m) =>
                      m.status === "active" && m.user_id !== dir.me.user_id,
                  )
                  .map((m) => (
                    <label className="check" key={m.user_id}>
                      <input type="checkbox" name="person" value={m.user_id} />
                      {m.display_name}
                    </label>
                  ))}
              </fieldset>
            )}
            {error && <p>{error}</p>}
            <button disabled={busy}>
              {direct ? "Open conversation" : "Create channel"}
            </button>
          </form>
        </article>
      ) : current ? (
        <Conversation
          initialRoot={startingRoot}
          key={current.id}
          {...{ client, dir, revision, room: current, connected, sync }}
          back={() => open("")}
        />
      ) : (
        <article>
          <p>
            {!loaded
              ? "Loading conversations…"
              : active
                ? "Conversation unavailable. Check your access."
                : "Select a channel to read messages."}
          </p>
        </article>
      )}
    </div>
  );
}
type TimelineProps = Props & {
  room: Room;
  revision: number;
  connected: boolean;
  sync: () => Promise<void>;
  back: () => void;
};
function Conversation({
  initialRoot,
  ...props
}: TimelineProps & { initialRoot: number | null }) {
  const [root, thread] = useState<number | null>(initialRoot);
  return (
    <Timeline key={root ?? "feed"} {...props} root={root} thread={thread} />
  );
}
function Timeline({
  root,
  thread,
  client,
  dir,
  room,
  revision,
  connected,
  sync,
  back,
}: TimelineProps & {
  root: number | null;
  thread: (id: number | null) => void;
}) {
  const [picker, pick] = useState<number | null>(null);
  async function react(mid: number, symbol: string, enabled: boolean) {
    pick(null);
    const result = await client.rpc("react", { mid, symbol, enabled });
    if (result.error) report("Could not update reaction.");
    else await reload();
  }
  const w = dir.space.id,
    c = room.id;
  const [rows, setRows] = useState<Message[]>([]),
    [error, report] = useState(""),
    [busy, setBusy] = useState(false),
    [failed, fail] = useState(false);
  const [term, search] = useState("");
  const [category, filter] = useState("all");
  const board = [
    "Customize",
    "Tasks",
    "Events",
    "Members",
    "Research",
    "Season",
    "Coaching",
    "Tournament",
  ].includes(category);
  const filtered = !!term || category !== "all";
  const [more, setMore] = useState(false);
  const { draft, change, clear, warning, flush } = useDraft(
    client,
    dir.me.user_id,
    w,
    c,
    root,
  );
  const activity = useActivity(client, room, dir);
  const labels = tags(dir, room);
  const input = useRef<HTMLTextAreaElement>(null);
  function compose(text: string) {
    if (busy) return;
    activity.type();
    change(text);
    fail(false);
  }
  const [editing, edit] = useState<Message | null>(null);
  const [history, inspect] = useState<{
    id: number;
    versions: string[];
  } | null>(null);
  async function revise(m: Message, replacement: string | null) {
    if (
      replacement === null &&
      !confirm("Delete this message? Its replies will remain.")
    )
      return;
    const result = await client.rpc("revise", {
      mid: m.id,
      expected: m.version,
      replacement,
    });
    if (result.error) {
      report("Could not save. Check access or reopen the latest version.");
      return;
    }
    edit(null);
    inspect(null);
    await reload();
  }
  const following = useRef(true);
  const sent = useRef<number | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const opening = useRef<{ after: number; through: number } | null>(null);
  const [boundary, setBoundary] = useState<number | null>(null);
  const earliest = useRef<number | null>(null);
  const reload = useCallback(
    async (before?: number) => {
      if (board) return;
      const ticket = ++request.current;
      // On reconnect, fetch through the oldest loaded item to reconcile
      // missed pages as well as edits or deletions to visible history.
      let cursor = before ?? null;
      const through = before ? null : earliest.current;
      const result: Message[] = [];
      let full = false;
      do {
        const page = await client.rpc("feed_with_cards", {
          root,
          c,
          term,
          category,
          older: cursor,
        });
        if (request.current !== ticket) return;
        if (page.error) {
          report("Could not load history.");
          return;
        }
        const batch: Message[] = page.data;
        result.push(...batch);
        full = batch.length === 50;
        cursor = batch.at(-1)?.id ?? null;
      } while (full && cursor && through && cursor > through);
      if (!before && !term && category === "all" && !opening.current) {
        const progress = root
          ? await client
              .from("thread_reads")
              .select("position:last_seen")
              .eq("root", root)
              .maybeSingle()
          : await client
              .from("read_states")
              .select("position:last_id")
              .eq("conversation_id", c)
              .maybeSingle();
        if (request.current !== ticket) return;
        if (progress.error) {
          report("Could not load read position.");
          return;
        }
        opening.current = {
          after: Number(progress.data?.position ?? 0),
          through: result[0]?.id ?? 0,
        };
      }
      const range = opening.current;
      if (range && !term && category === "all") {
        const first = result.findLast(
          (m) =>
            !m.removed &&
            m.sender !== dir.me.user_id &&
            m.id !== root &&
            m.id > range.after &&
            m.id <= range.through,
        );
        if (first || !before) setBoundary(first?.id ?? null);
      }
      report("");
      if (result.length || !before) earliest.current = cursor;
      setMore(full);
      result.reverse();
      setRows((old) => (before ? [...result, ...old] : result));
    },
    [client, c, category, term, root, board, dir.me.user_id],
  );
  useEffect(() => {
    const timer = setTimeout(() => void reload(), 70);
    return () => clearTimeout(timer);
  }, [revision, reload]);
  const reloadActive = useRef(0);
  async function mark(mid: number, kind: string, enabled: boolean) {
    const view = reloadActive.current;
    const result = await client.rpc("mark_message", {
      mid,
      category: kind,
      enabled,
    });
    if (result.error) {
      report("Could not change this message.");
      return;
    }
    if (view !== reloadActive.current) return;
    // A feed request started before this commit may still carry the old mark.
    request.current++;
    setRows((old) =>
      old
        .filter((m) => m.id !== mid || category !== kind || enabled)
        .map((m) =>
          m.id === mid
            ? { ...m, [kind === "pin" ? "pinned" : "saved"]: enabled }
            : m,
        ),
    );
    void reload();
  }
  function changeView(next: string, query: string) {
    reloadActive.current++;
    request.current++;
    earliest.current = null;
    setRows([]);
    setMore(false);
    filter(next);
    search(query);
    following.current = true;
  }
  const last =
    filtered || (root && !rows.at(-1)?.parent_id) ? undefined : rows.at(-1)?.id;
  useEffect(() => {
    const node = end.current;
    if (!node) return;
    if (last && sent.current && last >= sent.current) {
      following.current = true;
      sent.current = null;
    }
    if (following.current && node.parentElement)
      node.parentElement.scrollTop = node.parentElement.scrollHeight;
    if (!last || error) return;
    let visible = false;
    const advance = () => {
      if (visible && !document.hidden) {
        void (
          root
            ? client.rpc("read_thread", { parent: root, seen: last })
            : client.rpc("mark_read", { w, c, seen: last })
        ).then(({ error }) => {
          if (error) report("Could not update read position.");
          else void sync();
        });
      }
    };
    const observer = new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
      advance();
    });
    document.addEventListener("visibilitychange", advance);
    observer.observe(node);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", advance);
    };
  }, [client, root, last, w, c, sync, rows.length, failed, error]);
  return (
    <section className="timeline">
      <header>
        <button
          className="quiet"
          onClick={() => (root ? thread(null) : back())}
        >
          <ArrowLeft />
          {root ? "Thread · " + room.name : room.name}
        </button>
        <Schedule
          {...{ client, c, w, root, draft }}
          writable={room.writable && !filtered && !busy}
          clear={clear}
          flush={flush}
        />
        <SettingsPanel {...{ room, client, dir, sync }} />
        <small>{connected ? "Live" : "Connecting…"}</small>
      </header>
      {!root && (
        <Views
          discuss={(_, id) => thread(id)}
          {...{ room, dir, client, category, sync }}
          choose={(next) => {
            if (next !== category) changeView(next, "");
          }}
        />
      )}
      {!board && (
        <>
          {" "}
          <form
            key={category}
            className="lookup"
            onSubmit={(e) => {
              e.preventDefault();
              changeView(
                category,
                String(new FormData(e.currentTarget).get("query")).trim(),
              );
            }}
          >
            <input
              aria-label="Search channel"
              name="query"
              type="search"
              maxLength={200}
              placeholder="Search channel"
              onChange={(e) => {
                if (!e.target.value && term) changeView(category, "");
              }}
            />
            <button className="quiet" aria-label="Find messages">
              <Search />
            </button>
            <select
              aria-label="Message filter"
              value={category}
              onChange={(e) => changeView(e.target.value, term)}
            >
              <option value="all">All</option>
              <option value="saved">Saved</option>
              <option value="pin">Pinned</option>
              <option value="resources">Resources</option>
              <option value="mentions">Mentions</option>
            </select>
          </form>
          <div className="activity">
            <small aria-live="polite">{activity.status}</small>
            {room.writable && !filtered && (
              <select
                aria-label="Mention"
                value=""
                onChange={(e) => {
                  const next = draft.text + " @[" + e.target.value + "] ";
                  if (next.length > 4000) {
                    report("Message too long.");
                    return;
                  }
                  compose(next);
                  input.current?.focus();
                }}
              >
                <option value="" disabled>
                  @ Mention
                </option>
                {Array.from(labels).map(([id, name]) => (
                  <option key={id} value={id}>
                    {id.startsWith("role:") ? "Group · " : ""}
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div
            className="history"
            onScroll={(e) => {
              const el = e.currentTarget;
              following.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 98;
            }}
            role="log"
            aria-label="Messages"
          >
            {more && (
              <button
                className="outline"
                onClick={() => {
                  following.current = false;
                  void reload(rows[0]?.id);
                }}
              >
                Earlier messages
              </button>
            )}
            {!rows.length && !error && (
              <p>
                {filtered
                  ? "No matching messages."
                  : "Start the conversation in " + room.name + "."}
              </p>
            )}
            {rows.map((m) => (
              <div key={m.id} className="post">
                {!filtered && m.id === boundary && (
                  <div className="read-boundary">New since last visit</div>
                )}
                {!m.removed && (
                  <div className="marks">
                    <button
                      className="quiet"
                      aria-label="Save message"
                      aria-pressed={m.saved}
                      onClick={() => mark(m.id, "saved", !m.saved)}
                    >
                      <Bookmark />
                    </button>
                    {allowed(dir.me, "pins") ? (
                      <button
                        className="quiet"
                        aria-label="Pin message"
                        aria-pressed={m.pinned}
                        onClick={() => mark(m.id, "pin", !m.pinned)}
                      >
                        <Pin />
                      </button>
                    ) : (
                      m.pinned && <Pin aria-label="Pinned" />
                    )}
                  </div>
                )}
                <strong>
                  {dir.members.find((person) => person.user_id === m.sender)
                    ?.display_name || "Former member"}
                </strong>{" "}
                <time dateTime={m.created_at}>
                  {new Date(m.created_at).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </time>
                {m.removed ? (
                  <small>Message deleted</small>
                ) : (
                  <>
                    {m.edited_at && <small>Edited</small>}
                    {editing?.id === m.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void revise(
                            editing,
                            String(new FormData(e.currentTarget).get("body")),
                          );
                        }}
                      >
                        <textarea
                          aria-label="Edit text"
                          name="body"
                          defaultValue={editing.body}
                          required
                          maxLength={4000}
                        />
                        <button>Save changes</button>
                        <button
                          type="button"
                          className="quiet"
                          onClick={() => edit(null)}
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <Body text={formatTags(m.body, labels)} />
                    )}
                    {(m.poll || m.event) && (
                      <ChatCard
                        client={client}
                        dir={dir}
                        poll={m.poll}
                        event={m.event}
                      />
                    )}
                    {room.announcements && !m.parent_id && (
                      <Receipt
                        key={m.version}
                        client={client}
                        dir={dir}
                        message={m}
                      />
                    )}
                    {history?.id === m.id && (
                      <details open>
                        <summary>Previous versions</summary>
                        {history.versions.map((text, i) => (
                          <Body key={i} text={text} />
                        ))}
                      </details>
                    )}
                  </>
                )}
                {m.unread > 0 && !root && (
                  <small>{m.unread} unread in thread</small>
                )}
                <div className="responses">
                  {!root && (
                    <button
                      className="quiet"
                      onClick={() => thread(m.parent_id ?? m.id)}
                    >
                      <MessageCircle />
                      {m.parent_id
                        ? "View thread"
                        : m.replies
                          ? m.replies +
                            (m.replies === 1 ? " reply" : " replies")
                          : "Reply"}
                    </button>
                  )}
                  {!m.removed && (
                    <>
                      <Share
                        itemAction={
                          <>
                            {m.sender !== dir.me.user_id && (
                              <Report
                                key={m.version}
                                client={client}
                                id={m.id}
                                version={m.version}
                              />
                            )}
                            {room.writable ? (
                              <FromPost
                                client={client}
                                dir={dir}
                                room={room}
                                root={m.parent_id ?? m.id}
                              />
                            ) : null}
                          </>
                        }
                        client={client}
                        id={m.id}
                        w={w}
                        c={c}
                        writable={!filtered && room.writable}
                        quote={() => {
                          const next =
                            "> [Quoted message](#message-" +
                            m.id +
                            ")\n\n" +
                            draft.text;
                          if (next.length > 4000) report("Draft is too long.");
                          else {
                            compose(next);
                            input.current?.focus();
                          }
                        }}
                      />
                      {m.sender === dir.me.user_id && (
                        <>
                          <button className="quiet" onClick={() => edit(m)}>
                            Edit
                          </button>
                          <button
                            className="quiet"
                            onClick={() => revise(m, null)}
                          >
                            Delete
                          </button>
                          {m.edited_at && (
                            <button
                              className="quiet"
                              onClick={async () => {
                                if (history?.id === m.id) {
                                  inspect(null);
                                  return;
                                }
                                const { data, error } = await client
                                  .from("revisions")
                                  .select("prior")
                                  .eq("mid", m.id)
                                  .order("version");
                                if (error) report("Could not load revisions.");
                                else
                                  inspect({
                                    id: m.id,
                                    versions: data.map((r) => r.prior),
                                  });
                              }}
                            >
                              History
                            </button>
                          )}
                        </>
                      )}
                      {m.reactions.map((r) => (
                        <button
                          key={r.emoji}
                          className="outline"
                          aria-pressed={r.mine}
                          onClick={() => react(m.id, r.emoji, !r.mine)}
                        >
                          {r.emoji} {r.total}
                        </button>
                      ))}
                      <button
                        aria-label="React"
                        className="quiet"
                        aria-expanded={picker === m.id}
                        onClick={() => pick(picker === m.id ? null : m.id)}
                      >
                        <SmilePlus />
                      </button>
                      {picker === m.id && (
                        <div className="choices">
                          {["👍", "❤️", "🎉", "✅", "👀"].map((sym) => (
                            <button
                              className="quiet"
                              key={sym}
                              onClick={() =>
                                react(
                                  m.id,
                                  sym,
                                  !m.reactions.find((r) => r.emoji === sym)
                                    ?.mine,
                                )
                              }
                            >
                              {sym}
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
            <div ref={end} style={{ height: 1 }} />
          </div>
          {error && <button onClick={() => reload()}>{error} Retry</button>}
          {!root && !filtered && room.writable && (
            <PostCard
              key={c}
              client={client}
              dir={dir}
              c={c}
              sent={() => {
                following.current = true;
                void reload();
              }}
            />
          )}
          {!room.writable && <p className="readonly">Read-only conversation</p>}
          {busy && (
            <div role="status" className="pending-send">
              <strong>Sending…</strong>
              <Body text={formatTags(draft.text, labels)} />
            </div>
          )}
          {!filtered && room.writable && !busy && (
            <form
              className="composer"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!draft.text.trim() || busy) return;
                following.current = true;
                setBusy(true);
                if (!(await flush())) {
                  setBusy(false);
                  fail(true);
                  return;
                }
                const result = await client.rpc("send_to_channel", {
                  root,
                  w,
                  c,
                  content: draft.text,
                  token: draft.token,
                });
                setBusy(false);
                fail(!!result.error);
                if (!result.error) {
                  activity.stop();
                  sent.current = result.data;
                  following.current = true;
                  clear();
                  await reload();
                  requestAnimationFrame(() => {
                    const box = end.current?.parentElement;
                    if (box) box.scrollTop = box.scrollHeight;
                  });
                }
              }}
            >
              {warning}
              {failed && <p>Send failed. Your draft is saved in this tab.</p>}
              <DriveLink
                key={JSON.stringify([w, c, root])}
                client={client}
                w={w}
                insert={(url) => {
                  const next = draft.text + " [Google Drive](" + url + ") ";
                  if (next.length > 4000) report("Draft is too long.");
                  else compose(next);
                }}
              />
              <Format input={input} text={draft.text} change={compose} />
              <textarea
                ref={input}
                aria-label="Message"
                placeholder={root ? "Reply in thread" : "Message " + room.name}
                rows={2}
                maxLength={4000}
                disabled={busy}
                value={draft.text}
                onChange={(e) => compose(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <button
                aria-label={failed ? "Retry send" : "Send"}
                disabled={busy || !draft.text.trim()}
              >
                <Send />
                {failed ? "Retry" : ""}
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
