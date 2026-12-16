import { useEffect, useRef, useState, useCallback } from "react";
import type { Client, Directory } from "./api";
import { allowed } from "./model";
import type { Room } from "./rooms";

export function useActivity(client: Client, room: Room, dir: Directory) {
  const [people, show] = useState<{ person_id: string; typing: boolean }[]>([]);
  const last = useRef(0);
  const c = room.id;
  const notify = useCallback(
    async (signal: string) => {
      const { data, error } = await client.rpc("pulse", { c, signal });
      if (signal !== "away") show(error ? [] : data);
    },
    [client, c],
  );
  useEffect(() => {
    let ticks = 0;
    const heartbeat = () => {
      if (!document.hidden && navigator.onLine)
        void notify(ticks++ % 4 === 0 ? "active" : "poll");
    };
    const focus = () => {
      ticks = 0;
      if (document.hidden) void notify("away");
      else heartbeat();
    };
    const id = setInterval(heartbeat, 3000);
    document.addEventListener("visibilitychange", focus);
    queueMicrotask(heartbeat);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", focus);
      void notify("away");
    };
  }, [notify]);
  const names = people
    .filter((p) => p.typing && p.person_id !== dir.me.user_id)
    .map(
      (p) => dir.members.find((m) => m.user_id === p.person_id)?.display_name,
    )
    .filter(Boolean);
  return {
    status: names.length
      ? names.join(", ") + " typing…"
      : people.length
        ? people.length + " here"
        : "",
    type: () => {
      if (Date.now() - last.current > 2500) {
        last.current = Date.now();
        void notify("typing");
      }
    },
    stop: () => {
      last.current = 0;
      void notify("idle");
    },
  };
}
export function tags(dir: Directory, room: Room) {
  const members = dir.members.filter(
    (m) =>
      m.status === "active" &&
      (!room.private || room.people?.includes(m.user_id)),
  );
  return new Map<string, string>([
    ...members.map(
      (m) => ["user:" + m.user_id, m.display_name] as [string, string],
    ),
    ...members.flatMap((m) =>
      m.roles.map((r) => ["role:" + r.id, r.name] as [string, string]),
    ),
    ...(allowed(dir.me, "broadcast")
      ? [["channel:all", "channel"] as [string, string]]
      : []),
  ]);
}
export function formatTags(text: string, labels: Map<string, string>) {
  return text.replace(
    /@\[((?:user|role|channel):[a-f0-9l-]+)\]/g,
    (_, key) =>
      "@" +
      (key === "channel:all"
        ? "channel"
        : labels.get(key) || "unavailable"
      ).replace(/[^\p{L}\p{N} .-]/gu, ""),
  );
}
export function useWorkspacePresence(
  client: Client,
  w: string,
  user: string,
  directory: boolean,
) {
  const key = "presence:" + w + ":" + user;
  const [visible, set] = useState(() => localStorage.getItem(key) === "yes");
  const [here, update] = useState<string[]>([]);
  const [tab] = useState(() => crypto.randomUUID());
  useEffect(() => {
    let disposed = false;
    async function send() {
      if (!navigator.onLine) return;
      const active = visible && !document.hidden;
      const { data, error } = await client.rpc("workspace_presence", {
        w,
        tab,
        visible: active,
      });
      if (!disposed)
        update(
          error ? [] : data.map((row: { member_id: string }) => row.member_id),
        );
    }
    const sync = () => {
      if (!document.hidden && (directory || visible)) void send();
    };
    const interval = setInterval(sync, 20000);
    const onVisible = () => void send();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", sync);
    void send();
    return () => {
      disposed = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", sync);
    };
  }, [client, directory, tab, visible, w]);
  return {
    visible,
    here,
    share: (yes: boolean) => {
      localStorage.setItem(key, yes ? "yes" : "no");
      set(yes);
    },
  };
}
