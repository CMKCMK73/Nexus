import { useState, useRef, useCallback, useEffect } from "react";
import type { Client } from "./api";
type Draft = { text: string; token: string; base: string | null };
const blank = (): Draft => ({
  text: "",
  token: crypto.randomUUID(),
  base: null,
});
export function useDraft(
  client: Client,
  account: string,
  w: string,
  c: string,
  root: number | null,
) {
  const key = "nexus-draft:" + account + ":" + c + ":" + (root ?? "feed");
  const [draft, set] = useState<Draft>(
    () => JSON.parse(sessionStorage.getItem(key) || "null") || blank(),
  );
  const [status, note] = useState<
    "loading" | "saved" | "local" | "conflict" | "offline"
  >("loading");
  const current = useRef(draft);
  const dirty = useRef(false);
  const serial = useRef(Promise.resolve(true));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const store = useCallback(
    (value: Draft) => {
      current.current = value;
      set(value);
      sessionStorage.setItem(key, JSON.stringify(value));
    },
    [key],
  );
  const save = useCallback(() => {
    clearTimeout(timer.current);
    const work = async () => {
      if (!dirty.current) return true;
      const value = current.current;
      const { data, error } = await client.rpc("save_draft", {
        account,
        w,
        c,
        root,
        request: value.token,
        previous: value.base ?? null,
        content: value.text,
      });
      if (error) {
        note("offline");
        return false;
      }
      if (!data) {
        note("conflict");
        return false;
      }
      const base = value.text ? value.token : null;
      const latest = current.current;
      current.current = { ...latest, base };
      if (latest.token === value.token) {
        dirty.current = false;
        if (
          JSON.parse(sessionStorage.getItem(key) || "null")?.token ===
          value.token
        )
          sessionStorage.removeItem(key);
        note("saved");
      } else if (
        JSON.parse(sessionStorage.getItem(key) || "null")?.token ===
        latest.token
      )
        sessionStorage.setItem(key, JSON.stringify(current.current));
      return true;
    };
    serial.current = serial.current.then(work, work);
    return serial.current;
  }, [client, account, c, w, root, key]);
  const load = useCallback(
    async (choice?: "mine" | "remote") => {
      const { data, error } = await client
        .from("drafts")
        .select("body,token")
        .eq("author", account)
        .eq("conversation_id", c)
        .eq("thread", root ?? 0)
        .maybeSingle();
      if (error) {
        note("offline");
        return;
      }
      const local = current.current;
      const token = data?.token ?? null;
      if (
        choice !== "remote" &&
        (dirty.current || sessionStorage.getItem(key))
      ) {
        if (
          choice !== "mine" &&
          token !== local.token &&
          (local.base ?? null) !== token
        ) {
          note("conflict");
          return;
        }
        dirty.current = true;
        store({ ...local, base: token });
        await save();
      } else {
        sessionStorage.removeItem(key);
        const next = data
          ? { text: data.body, token: data.token, base: data.token }
          : blank();
        current.current = next;
        set(next);
        dirty.current = false;
        note("saved");
      }
    },
    [client, c, root, account, key, save, store],
  );
  useEffect(() => {
    const reconnect = () => void load();
    reconnect();
    window.addEventListener("online", reconnect);
    return () => {
      window.removeEventListener("online", reconnect);
      if (dirty.current) void save();
    };
  }, [load, save]);
  function change(text: string) {
    dirty.current = true;
    store({ text, token: crypto.randomUUID(), base: current.current.base });
    if (status === "conflict") return;
    note("local");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 550);
  }
  function clear() {
    if (current.current.token !== draft.token) return;
    clearTimeout(timer.current);
    dirty.current = false;
    sessionStorage.removeItem(key);
    current.current = blank();
    set(current.current);
    note("saved");
  }
  const warning =
    status === "conflict" ? (
      <div className="draftNotice">
        Draft changed elsewhere.
        <button
          className="outline"
          type="button"
          onClick={() => load("remote")}
        >
          Load saved version
        </button>
        <button className="outline" type="button" onClick={() => load("mine")}>
          Keep this version
        </button>
      </div>
    ) : status === "offline" ? (
      <button className="outline" type="button" onClick={() => load()}>
        Draft sync unavailable · Retry
      </button>
    ) : null;
  return {
    draft,
    change,
    clear,
    warning,
    flush: () => (status === "conflict" ? Promise.resolve(false) : save()),
  };
}
