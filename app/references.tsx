import { createPortal } from "react-dom";
import { driveRequest, DriveBrowser } from "./drive-client";
import { driveReference } from "./drive";
import { useState, useEffect, useRef } from "react";
import { MoreHorizontal, Paperclip } from "lucide-react";
import type { Client } from "./api";
import { Body } from "./rich";
import type { Room } from "./rooms";

export function LinkedPost({ client }: { client: Client }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [content, set] = useState("");
  useEffect(() => {
    let sequence = 0;
    async function read() {
      const n = ++sequence;
      const id = location.hash.match(/^#message-(\d+)$/)?.[1];
      if (!id) {
        modal.current?.close();
        return;
      }
      if (!modal.current?.open) {
        set("Loading…");
        modal.current?.showModal();
      }
      const { data, error } = await client
        .from("messages")
        .select("body,removed")
        .eq("id", id)
        .maybeSingle();
      if (sequence !== n) return;
      set(
        error || !data || data.removed
          ? "Message unavailable."
          : data.body.replace(/@\[(user|role):[\da-f-]+\]/g, "@mention"),
      );
    }
    queueMicrotask(read);
    window.addEventListener("hashchange", read);
    window.addEventListener("nexus-access", read);
    window.addEventListener("focus", read);
    const timer = setInterval(() => {
      if (location.hash && !document.hidden) void read();
    }, 30000);
    return () => {
      sequence++;
      window.removeEventListener("hashchange", read);
      window.removeEventListener("nexus-access", read);
      window.removeEventListener("focus", read);
      clearInterval(timer);
    };
  }, [client]);
  return (
    <dialog
      ref={modal}
      aria-label="Linked message"
      onClose={() => {
        history.replaceState(null, "", location.pathname + location.search);
        set("");
      }}
    >
      <h2>Linked message</h2>
      <Body text={content} />
      <button onClick={() => modal.current?.close()}>Close</button>
    </dialog>
  );
}
export function Share({
  itemAction,
  client,
  id,
  w,
  c,
  quote,
  writable,
}: {
  client: Client;
  id: number;
  w: string;
  c: string;
  itemAction: React.ReactNode;
  quote: () => void;
  writable: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [status, say] = useState(""),
    [rooms, list] = useState<Room[]>([]);
  const token = useRef("");
  return (
    <>
      <button
        className="quiet"
        aria-label="Message actions"
        onClick={async () => {
          ref.current?.showModal();
          say("");
          token.current = crypto.randomUUID();
          const result = await client.rpc("rooms", { w });
          if (result.error) say("Unable to check destinations.");
          list(
            (result.data || []).filter(
              (r: Room) => r.id !== c && r.writable && !r.direct,
            ),
          );
        }}
      >
        <MoreHorizontal />
      </button>
      <dialog aria-label="Share message" ref={ref}>
        <button onClick={() => ref.current?.close()}>Close</button>
        <button
          className="quiet"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                location.origin + "/#message-" + id,
              );
              say("Link copied.");
            } catch {
              say("Clipboard unavailable. Use the message link below.");
            }
          }}
        >
          Copy link
        </button>
        <a href={"#message-" + id} onClick={() => ref.current?.close()}>
          Open message link
        </a>
        {itemAction}
        {writable && (
          <button
            className="quiet"
            onClick={() => {
              ref.current?.close();
              quote();
            }}
          >
            Quote reply
          </button>
        )}
        {rooms.length > 0 && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const destination = new FormData(e.currentTarget).get(
                "destination",
              );
              const result = await client.rpc("forward_post", {
                mid: id,
                destination,
                token: token.current,
              });
              if (result.error)
                say("Unable to forward. Check recipient access.");
              else {
                say("Forwarded as a protected link.");
                list([]);
              }
            }}
          >
            <label>
              Forward to channel
              <select name="destination" required>
                {rooms.map((r) => (
                  <option value={r.id} key={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <button>Forward</button>
          </form>
        )}
        <p aria-live="polite">{status}</p>
      </dialog>
    </>
  );
}
export function DriveLink({
  insert,
  client,
  w,
}: {
  client: Client;
  w: string;
  insert: (url: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, set] = useState(false);
  const [open, toggle] = useState(false);
  const [connected, change] = useState(false);
  useEffect(() => {
    if (!open) return;
    const modal = ref.current!;
    modal.showModal();
    let live = true;
    async function check() {
      const config = await fetch("/api/drive", { cache: "no-store" });
      if (!config.ok || (await config.json()).state !== "enabled") return;
      const result = await driveRequest(client, w, "status");
      if (live) change(result.state === "connected");
    }
    void check().catch(() => {
      if (live) change(false);
    });
    return () => {
      live = false;
    };
  }, [open, client, w]);
  return (
    <>
      <button
        type="button"
        className="quiet"
        aria-label="Attach Google Drive link"
        onClick={() => toggle(true)}
      >
        <Paperclip />
      </button>
      {open &&
        createPortal(
          <dialog
            aria-label="Drive reference"
            ref={ref}
            onSubmit={(e) => e.stopPropagation()}
            onClose={() => {
              toggle(false);
              change(false);
              set(false);
            }}
          >
            <p>
              Paste a Google Drive or Docs link. Sharing a reference leaves
              Google permissions unchanged.
            </p>
            <label>
              Drive URL
              <input
                inputMode="url"
                aria-label="Drive URL"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
              />
            </label>
            {error && (
              <p>Enter a valid HTTPS Google document, file or folder link.</p>
            )}
            <button
              type="button"
              onClick={() => {
                const field = ref.current!.querySelector("input")!;
                try {
                  const url = driveReference(field.value);
                  if (!url) throw Error();
                  insert(url.href.replaceAll(")", "%29"));
                  field.value = "";
                  set(false);
                  ref.current?.close();
                } catch {
                  set(true);
                }
              }}
            >
              Insert reference
            </button>
            <button
              type="button"
              className="quiet"
              onClick={() => ref.current?.close()}
            >
              Cancel
            </button>
            {connected && (
              <DriveBrowser
                client={client}
                w={w}
                pick={(href) => {
                  insert(href);
                  ref.current?.close();
                }}
              />
            )}
          </dialog>,
          document.body,
        )}
    </>
  );
}
