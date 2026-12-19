import {
  Connection,
  FileDetails,
  DriveBrowser,
  DriveActions,
} from "./drive-client";
import { useEffect, useState } from "react";
import {
  ExternalLink,
  Bookmark,
  LayoutGrid,
  List,
  RefreshCw,
} from "lucide-react";
import type { Discussion } from "./messages";
import type { Client } from "./api";
import { driveLinks, referenceCaption } from "./drive";

type Post = {
  id: number;
  channel_name: string;
  body: string;
  created_at: string;
  saved: boolean;
  pinned: boolean;
};
export function Resources({
  client,
  w,
  discuss,
}: {
  client: Client;
  w: string;
  discuss: (d: Discussion) => void;
}) {
  const [connected, change] = useState(false);
  const [opening, start] = useState(false);
  async function openThread(post: Post) {
    start(true);
    const { data, error } = await client
      .from("messages")
      .select("conversation_id,parent_id,body")
      .eq("workspace_id", w)
      .eq("id", post.id)
      .eq("removed", false)
      .maybeSingle();
    start(false);
    if (error || !data || data.body !== post.body) {
      report(
        "This reference changed or is unavailable. Refresh to see current links.",
      );
      show((rows) => rows.filter((row) => row.id !== post.id));
      return;
    }
    discuss({ channel: data.conversation_id, root: data.parent_id ?? post.id });
  }
  const [collection, choose] = useState("recent");
  const [term, search] = useState("");
  const [page, paginate] = useState<number[]>([]);
  const [posts, show] = useState<Post[]>([]);
  const [grid, layout] = useState(false);
  const [error, report] = useState("");
  const [refresh, update] = useState(0);
  const [loading, wait] = useState(true);
  const [writing, mark] = useState(false);
  const before = page.at(-1) ?? null;
  useEffect(() => {
    let active = true,
      serial = 0;
    async function load(clear: boolean) {
      const n = ++serial;
      if (clear) {
        show([]);
        wait(true);
      }
      const { data, error } = await client.rpc("resource_posts", {
        w,
        query_text: term.trim(),
        collection,
        before_id: before,
      });
      if (!active || serial !== n) return;
      wait(false);
      show(error ? [] : data);
      report(
        error
          ? "Could not load references. Check your connection and refresh."
          : "",
      );
    }
    const start = setTimeout(() => void load(true), 160);
    const invalidate = () => void load(true);
    const check = () => {
      if (!document.hidden) void load(false);
    };
    window.addEventListener("nexus-access", invalidate);
    window.addEventListener("focus", check);
    const poll = setInterval(check, 30000);
    return () => {
      active = false;
      clearTimeout(start);
      clearInterval(poll);
      window.removeEventListener("nexus-access", invalidate);
      window.removeEventListener("focus", check);
    };
  }, [client, w, collection, term, before, refresh]);
  async function save(post: Post) {
    mark(true);
    const { error } = await client.rpc("mark_message", {
      mid: post.id,
      category: "saved",
      enabled: !post.saved,
    });
    mark(false);
    if (error) {
      report("Could not change your bookmark. Check your access.");
      return;
    }
    update((v) => v + 1);
  }
  const entries = posts
    .map((post) => ({ post, links: driveLinks(post.body) }))
    .filter((row) => row.links.length);
  return (
    <article className="library">
      <h1>Resources</h1>
      <Connection client={client} w={w} change={change} />
      {connected && <DriveBrowser client={client} w={w} />}
      <p>
        Drive links from conversations you can read. Google checks file access
        when you open a link.
      </p>
      <div className="resource-tools">
        <input
          type="search"
          aria-label="Search shared messages and channel names"
          placeholder="Search messages or channels"
          maxLength={200}
          value={term}
          onChange={(e) => {
            search(e.target.value);
            paginate([]);
          }}
        />
        <select
          aria-label="Reference collection"
          value={collection}
          onChange={(e) => {
            choose(e.target.value);
            paginate([]);
          }}
        >
          <option value="recent">Recent</option>
          <option value="others">Shared by others</option>
          <option value="saved">Saved messages</option>
          <option value="pins">Pinned messages</option>
        </select>
        <button
          className="outline"
          aria-label={grid ? "List view" : "Grid view"}
          onClick={() => layout(!grid)}
        >
          {grid ? <List /> : <LayoutGrid />}
        </button>
        <button
          className="outline"
          aria-label="Refresh references"
          onClick={() => update((v) => v + 1)}
        >
          <RefreshCw />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {loading ? (
        <p role="status">Loading references…</p>
      ) : !error && !entries.length ? (
        <p role="status">No matching Drive links on this page.</p>
      ) : null}
      <div className={grid ? "resources cards" : "resources"}>
        {entries.map(({ post, links }) => (
          <section key={post.id}>
            <div className="resource-heading">
              <h2>{post.channel_name}</h2>
              <button
                className="quiet"
                disabled={writing}
                aria-label="Save source message"
                aria-pressed={post.saved}
                onClick={() => save(post)}
              >
                <Bookmark fill={post.saved ? "currentColor" : "none"} />
              </button>
            </div>
            <small>
              {new Date(post.created_at).toLocaleString()}
              {post.pinned ? " · Pinned" : ""}
            </small>
            {referenceCaption(post.body) && (
              <p>{referenceCaption(post.body)}</p>
            )}
            {links.map((link, i) => (
              <div key={link.href}>
                <a href={link.href} rel="noopener noreferrer" target="_blank">
                  {link.kind} ·{" "}
                  {link.id.length > 20
                    ? link.id.slice(0, 8) + "…" + link.id.slice(-5)
                    : link.id}
                  {links.length > 1 ? " (" + (i + 1) + ")" : ""}{" "}
                  <ExternalLink aria-hidden size={15} />
                </a>
                <DriveActions
                  href={link.href}
                  label={link.kind + " " + link.id}
                />
                {connected && (
                  <FileDetails
                    client={client}
                    w={w}
                    file={link.id}
                    message={post.id}
                  />
                )}
              </div>
            ))}
            <div className="discussion-links">
              <button
                className="outline"
                disabled={opening}
                onClick={() => openThread(post)}
              >
                Discuss
              </button>
              <a href={"#message-" + post.id}>View source message</a>
            </div>
          </section>
        ))}
      </div>
      <div className="resource-tools">
        {!!page.length && (
          <button
            className="outline"
            onClick={() => paginate(page.slice(0, -1))}
          >
            Newer references
          </button>
        )}
        {posts.length === 25 && (
          <button
            className="outline"
            onClick={() => paginate([...page, posts.at(-1)!.id])}
          >
            Older references
          </button>
        )}
      </div>
    </article>
  );
}
