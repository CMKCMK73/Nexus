import { useState, useEffect } from "react";
import type { Client } from "./api";
export async function driveRequest(
  client: Client,
  w: string,
  action: string,
  extra: Record<string, unknown> = {},
) {
  const {
    data: { session },
  } = await client.auth.getSession();
  if (!session) throw Error("Sign in required");
  const response = await fetch("/api/drive", {
    method: "POST",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({ ...extra, w, action }),
    signal: AbortSignal.timeout(16000),
  });
  if (!response.ok) throw Error("Drive unavailable");
  return response.json() as Promise<{
    state: string;
    url?: string;
    name?: string;
    mimeType?: string;
  }>;
}
type Props = { client: Client; w: string };
export function Connection({
  client,
  w,
  change,
}: { change: (connected: boolean) => void } & Props) {
  const [state, set] = useState("disabled"),
    [note, report] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    let live = true;
    async function init() {
      const config = await fetch("/api/drive", { cache: "no-store" });
      if (!config.ok || (await config.json()).state !== "enabled") return;
      const result = await driveRequest(client, w, "status");
      if (live) {
        set(result.state);
        change(result.state === "connected");
      }
    }
    void init().catch(() => {
      if (live)
        report("Drive connection unavailable. You can still open links.");
    });
    return () => {
      live = false;
    };
  }, [client, w, change]);
  async function toggle() {
    const active = state === "connected";
    if (
      active &&
      !confirm(
        "Disconnect Google Drive? Google may also revoke this app’s permission in other workspaces. Your files will stay in Drive.",
      )
    )
      return;
    wait(true);
    report("");
    try {
      const result = await driveRequest(
        client,
        w,
        active ? "disconnect" : "start",
      );
      if (active) {
        if (!["disconnected", "local-only"].includes(result.state))
          throw Error();
        change(false);
        set("connect");
        report(
          result.state === "local-only"
            ? "Disconnected from Nexus. Remove the remaining access in your Google Account settings."
            : "Drive disconnected.",
        );
      } else {
        const url = new URL(result.url ?? "");
        const nonce = url.searchParams.get("state");
        if (url.origin !== "https://accounts.google.com" || !nonce)
          throw Error();
        sessionStorage.setItem(
          "nexus-drive-pending",
          JSON.stringify({ w, nonce }),
        );
        location.assign(url.href);
      }
    } catch {
      report(
        "Drive could not update your connection. Wait a moment and retry.",
      );
    } finally {
      wait(false);
    }
  }
  if (state === "disabled" && !note) return null;
  return (
    <section aria-label="Personal Google Drive">
      {state !== "disabled" && (
        <>
          <p>
            {state === "connected"
              ? "Personal Drive connected. Google controls which file details are available."
              : "Optional access to files you choose with Google. Connecting does not change sharing."}
          </p>
          <button disabled={busy} className="outline" onClick={toggle}>
            {state === "connected"
              ? "Disconnect Drive"
              : "Connect Google Drive"}
          </button>
        </>
      )}
      {note && <p aria-live="polite">{note}</p>}
    </section>
  );
}
export function FileDetails({
  client,
  w,
  file,
  message,
}: Props & { file: string; message: number }) {
  const [detail, show] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    if (!detail) return;
    const clear = () => show("");
    const timer = setTimeout(clear, 30000);
    window.addEventListener("nexus-access", clear);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("nexus-access", clear);
    };
  }, [detail]);
  async function lookup() {
    wait(true);
    show("");
    try {
      const result = await driveRequest(client, w, "metadata", {
        file,
        message,
      });
      show(
        result.state === "ready" && result.name
          ? result.name + " · " + result.mimeType
          : result.state === "reconnect" || result.state === "connect"
            ? "Reconnect Drive to view details."
            : "Details unavailable. Try opening the link in Google.",
      );
    } catch {
      show("Google is unavailable. Try again later.");
    } finally {
      wait(false);
    }
  }
  return (
    <div>
      <button className="outline" disabled={busy} onClick={lookup}>
        Check file details
      </button>
      <p aria-live="polite">{detail}</p>
    </div>
  );
}
