"use client";
import { useWorkspacePresence } from "./activity";
import { LinkedPost } from "./references";
import { Palette, Resize } from "./navigation";
import { Applications } from "./applications";

import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type FormEvent,
} from "react";
import {
  Users,
  Settings2,
  UserRound,
  LogOut,
  ArrowRight,
  Search,
  SunMoon,
  ShieldCheck,
  MailPlus,
  ChevronRight,
  ArrowLeft,
} from "lucide-react";
import { Home, SearchView } from "./overview";
import { Notifications, useInbox } from "./inbox";
import { Bell } from "lucide-react";
import { Review } from "./moderation";
import { Metrics } from "./metrics";
import { Handbook } from "./handbook";
import { BookOpen } from "lucide-react";
import { Forms } from "./forms";
import { ClipboardList } from "lucide-react";
import { Polls } from "./polls";
import { House, BookMarked, Vote } from "lucide-react";
import { Board } from "./items";
import { CalendarDays, Ellipsis, ListChecks } from "lucide-react";
import { Resources } from "./resources";
import { FolderOpen } from "lucide-react";
import { Messages, type Discussion } from "./messages";
import { MessageSquare } from "lucide-react";
import { connect, load, type Client, type Directory } from "./api";
import { actions, filterMembers, power, type Member } from "./model";

const db = connect();
const localMail =
  process.env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:54321";
const previewEmail = "preview-owner@example.test";
type Invite = { invitation: string; workspace: string };
const field = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  return (key: string) => String(data.get(key) || "").trim();
};
function Brand() {
  return (
    <strong className="brand">
      <i />
      nexus
    </strong>
  );
}
function Theme() {
  const [mode, set] = useState("system");
  useEffect(() => {
    const mode = localStorage.getItem("theme") || "system";
    document.documentElement.dataset.theme = mode;
    queueMicrotask(() => set(mode));
  }, []);
  return (
    <label className="theme">
      <SunMoon size={17} />
      <select
        aria-label="Theme"
        value={mode}
        onChange={(e) => {
          const v = e.target.value;
          localStorage.setItem("theme", v);
          document.documentElement.dataset.theme = v;
          set(v);
        }}
      >
        {["System", "Light", "Dark"].map((x) => (
          <option key={x} value={x.toLowerCase()}>
            {x}
          </option>
        ))}
      </select>
    </label>
  );
}
function Avatar({ name, icon }: { name: string; icon?: string }) {
  return (
    <span aria-hidden className="avatar">
      {icon ||
        name
          .split(/\s+/)
          .slice(0, 2)
          .map((n) => n[0])
          .join("")
          .toUpperCase()}
    </span>
  );
}
function Account({ client }: { client: Client }) {
  const [mailbox, setMailbox] = useState("");
  const [user, setUser] = useState<string | null>();
  const [mode, setMode] = useState<"login" | "reset" | "password" | "activate">(
    "login",
  );
  const [busy, setBusy] = useState(false),
    [notice, say] = useState("");
  const [dir, setDir] = useState<Directory | null>(),
    [invites, setInvites] = useState<Invite[]>([]);
  const [offline, setOffline] = useState(false);
  const epoch = useRef(0);
  const refresh = useCallback(
    async (id: string, preferred?: string) => {
      const token = ++epoch.current;
      try {
        const data = await load(
          client,
          id,
          preferred ?? localStorage.getItem("space:" + id) ?? "",
        );
        const result = await client.rpc("inbox").throwOnError();
        if (epoch.current !== token) return;
        if (data) localStorage.setItem("space:" + id, data.space.id);
        setDir(data);
        setInvites(result.data || []);
      } catch {
        if (epoch.current === token) {
          setDir(undefined);
          setInvites([]);
          say(
            "Unable to load your workspace. Check your connection and try again.",
          );
        }
      }
    },
    [client],
  );
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const code = params.get("code");
    if (code || params.has("error")) {
      history.replaceState(null, "", location.pathname);
      const failed = () =>
        say("Recovery link unavailable. Request a new link in this browser.");
      if (code)
        void client.auth
          .exchangeCodeForSession(code)
          .then(({ data, error }) => {
            if (
              error ||
              !("redirectType" in data) ||
              data.redirectType !== "PASSWORD_RECOVERY"
            )
              failed();
            else setMode("password");
          })
          .catch(failed);
      else queueMicrotask(failed);
    }
    const network = () => setOffline(!navigator.onLine);
    network();
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") setMode("password");
      if (!session) {
        Object.keys(sessionStorage)
          .filter((k) => k.startsWith("nexus-draft:"))
          .forEach((k) => sessionStorage.removeItem(k));
        epoch.current++;
        setDir(undefined);
        setInvites([]);
      }
      setUser(session?.user.id ?? null);
    });
    return () => {
      data.subscription.unsubscribe();
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
    };
  }, [client]);
  useEffect(() => {
    if (!user || mode === "password") return;
    const sync = () => {
      if (!document.hidden) void refresh(user);
    };
    sync();
    window.addEventListener("focus", sync);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    let pending: ReturnType<typeof setTimeout> | undefined;
    const invalidate = () => {
      clearTimeout(pending);
      pending = setTimeout(() => {
        void refresh(user);
        window.dispatchEvent(new Event("nexus-access"));
      }, 80);
    };
    const channel = client
      .channel("access-" + crypto.randomUUID())
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "access_versions",
          filter: "account=eq." + user,
        },
        invalidate,
      )
      .subscribe();
    const timer = setInterval(sync, 60000);
    return () => {
      epoch.current += 1;
      clearTimeout(pending);
      void client.removeChannel(channel);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
      clearInterval(timer);
      window.removeEventListener("focus", sync);
    };
  }, [client, refresh, user, mode]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    say("");
    try {
      await fn();
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Request failed. Check your access and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  function auth(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email")).trim(),
      password = String(form.get("password"));
    if (
      localMail &&
      (mode === "activate" || mode === "reset") &&
      !/^[^@]+@example[.]test$/i.test(email)
    ) {
      say(
        "Local email stays in Mailpit. Use the preview account or a provisioned @example.test address.",
      );
      return;
    }
    void run(async () => {
      const { error } =
        mode === "activate" || mode === "reset"
          ? await client.auth.resetPasswordForEmail(email, {
              redirectTo: location.origin,
            })
          : mode === "password"
            ? await client.auth.updateUser({ password })
            : await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (localMail && (mode === "activate" || mode === "reset")) {
        setMailbox(email);
        setMode("login");
        return;
      }
      if (mode === "activate")
        say(
          "If your account is ready, check your email. Open the link in this browser to set a password.",
        );
      if (mode === "reset")
        say(
          "If the account exists, check your email for a recovery link. Open it in this browser.",
        );
      if (mode === "password") say("Password updated.");
      setMode("login");
    });
  }
  const signout = (
    <button
      className="quiet"
      aria-label="Sign out"
      title="Sign out"
      disabled={busy}
      onClick={() =>
        run(async () => {
          const { error } = await client.auth.signOut({ scope: "local" });
          if (error) throw error;
          setMode("login");
        })
      }
    >
      <LogOut />
      Sign out
    </button>
  );
  const invitations = invites.map((i) => (
    <form
      key={i.invitation}
      onSubmit={(e) => {
        const get = field(e);
        void run(async () => {
          await client
            .rpc("join_workspace", {
              ticket: i.invitation,
              nickname: get("name"),
            })
            .throwOnError();
          await refresh(user!);
        });
      }}
    >
      <h2>Join {i.workspace}</h2>
      <label>
        Display name
        <input required name="name" maxLength={80} />
      </label>
      <button disabled={busy}>Accept invitation</button>
    </form>
  ));
  return (
    <>
      {user && <LinkedPost key={user} client={client} />}
      {offline && <div role="alert">Offline · Changes need a connection</div>}
      {notice && (
        <div role="status">
          {notice}
          <button onClick={() => say("")} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      {user === undefined ? (
        <main>Connecting…</main>
      ) : !user || mode === "password" ? (
        <main className="entry">
          <header>
            <Brand />
            <Theme />
          </header>
          {mailbox && mode === "login" && !user ? (
            <section className="login mailbox">
              <h1>Open local mail</h1>
              <p role="status">
                If this account is provisioned, look for the newest message to{" "}
                <strong>{mailbox}</strong> in Mailpit.
              </p>
              <p>
                Open the link in this browser to choose your password. Local
                messages never reach your regular inbox.
              </p>
              <a
                href="http://127.0.0.1:54324/"
                target="_blank"
                rel="noreferrer noopener"
              >
                Open Mailpit
              </a>
              <button className="outline" onClick={() => setMailbox("")}>
                Back to sign in
              </button>
            </section>
          ) : (
            <form onSubmit={auth} className="login">
              <h1>
                {mode === "login"
                  ? "Welcome back"
                  : mode === "reset"
                    ? "Reset your password"
                    : mode === "activate"
                      ? "First sign-in"
                      : "Choose a password"}
              </h1>
              <p>
                {mode === "login"
                  ? "Sign in to your club workspace."
                  : localMail && mode !== "password"
                    ? "Local preview. Use the prefilled account or another provisioned @example.test address. Links go to Mailpit on this computer."
                    : mode === "reset"
                      ? "We’ll email you a secure link."
                      : mode === "activate"
                        ? "Use the email address your club operator verified. This link sets your first password."
                        : "Use at least 10 characters."}
              </p>
              {mode !== "password" && (
                <label>
                  Email address
                  <input
                    autoComplete="email"
                    type="email"
                    name="email"
                    key={mode}
                    defaultValue={
                      localMail && mode !== "login" ? previewEmail : ""
                    }
                    required
                  />
                </label>
              )}
              {(mode === "login" || mode === "password") && (
                <label>
                  Password
                  <input
                    type="password"
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    name="password"
                    minLength={mode === "password" ? 10 : 1}
                    required
                  />
                </label>
              )}
              <button disabled={busy}>
                {mode === "login"
                  ? "Sign in"
                  : mode === "reset"
                    ? "Send recovery link"
                    : mode === "activate"
                      ? "Send setup link"
                      : "Update password"}
                <ArrowRight />
              </button>
              {mode === "login" && (
                <button
                  type="button"
                  className="outline"
                  onClick={() => {
                    say("");
                    setMode("activate");
                  }}
                >
                  First sign-in
                </button>
              )}
              {mode !== "password" && (
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    say("");
                    setMode(mode === "login" ? "reset" : "login");
                  }}
                >
                  {mode === "login" ? "Forgot password?" : "Back to sign in"}
                </button>
              )}
            </form>
          )}
        </main>
      ) : !dir || dir.me.user_id !== user ? (
        <main className="empty">
          <Brand />
          <h1>{dir === null ? "Your invitations" : "Opening workspace…"}</h1>
          {invitations}
          <Applications client={client} />
          {dir === null && !invites.length && (
            <p>
              No active workspace. Ask your club administrator about access.
            </p>
          )}
          <button disabled={busy} onClick={() => run(() => refresh(user))}>
            Refresh
          </button>
          {signout}
        </main>
      ) : (
        <Workspace
          key={user + dir.space.id}
          {...{ client, dir, signout, invitations, busy }}
          switchTo={(id) => run(() => refresh(user, id))}
          save={(request, message) =>
            run(async () => {
              const result = await request();
              if (result.error)
                throw Error(
                  "Change rejected. Check your permissions and the entered details.",
                );
              say(message);
              await refresh(user);
            })
          }
        />
      )}
    </>
  );
}
export default function Page() {
  return db ? (
    <Account client={db} />
  ) : (
    <main>Check the Supabase URL and publishable key.</main>
  );
}
type Props = {
  client: Client;
  dir: NonNullable<Directory>;
  signout: React.ReactNode;
  invitations: React.ReactNode[];
  busy: boolean;
  switchTo: (id: string) => void;
  save: (
    request: () => PromiseLike<{ error: unknown }>,
    message: string,
  ) => void;
};
function Workspace({
  client,
  dir,
  signout,
  invitations,
  busy,
  switchTo,
  save,
}: Props) {
  const { me, space, spaces, members } = dir,
    w = space.id;
  const [discussion, setDiscussion] = useState<Discussion>();
  const [focus, focusOn] = useState("");
  function visit(title: string, id = "") {
    go(
      title,
      title === "Messages" && id ? { channel: id, root: null } : undefined,
    );
    if (title === "Members") {
      select(id);
      search("");
      filter("");
      setTeam("");
      setEvent("");
    } else focusOn(id);
  }
  function go(title: string, target?: Discussion) {
    focusOn("");
    setDiscussion(target);
    expand(false);
    setTab(title);
  }
  const [expanded, expand] = useState(false);
  const [tab, setTab] = useState("Home"),
    [selected, select] = useState(""),
    [query, search] = useState(""),
    [role, filter] = useState("");
  const presence = useWorkspacePresence(
    client,
    w,
    me.user_id,
    tab === "Members",
  );
  const notifications = useInbox(client, w, tab === "Notifications");
  const prefKey = "appearance:" + w + ":" + me.user_id;
  const [accent, setAccent] = useState(
    () => localStorage.getItem(prefKey) || "workspace",
  );
  const [compact, setCompact] = useState(
    () => localStorage.getItem(prefKey + ":compact") === "yes",
  );
  const person = members.find((m) => m.user_id === selected);
  const admin = power(me) > 1,
    owner = power(me) === 3;
  const titles = [
    "Home",
    "Members",
    "Messages",
    "Resources",
    "Tasks",
    "Calendar",
    "Search and saved",
    "Polls",
    "Forms",
    "Notifications",
    "Handbook",
    "Profile",
    ...(admin ? ["Administration"] : []),
  ];
  const icons = [
    House,
    Users,
    MessageSquare,
    FolderOpen,
    ListChecks,
    CalendarDays,
    BookMarked,
    Vote,
    ClipboardList,
    Bell,
    BookOpen,
    UserRound,
    Settings2,
  ];
  const [team, setTeam] = useState(""),
    [event, setEvent] = useState("");
  const mine = dir.contacts.find((v) => v.user_id === me.user_id);
  const [label, choose] = useState("");
  const preset = dir.custom.find((r) => r.name === label);
  const visible = filterMembers(members, query, role).filter(
    (m) => (!team || team === m.team) && (!event || event === m.event_name),
  );
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") select("");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  function details(m: Member) {
    const link = dir.links.find(
      (l) => l.requester === m.user_id || l.recipient === m.user_id,
    );
    const family = (operation: string) =>
      save(
        () => client.rpc("family", { w, person: m.user_id, operation }),
        "Family link updated",
      );
    return (
      <section className="details">
        <button className="quiet" onClick={() => select("")}>
          <ArrowLeft />
          All members
        </button>
        <Avatar icon={m.avatar} name={m.display_name} />
        <h2>{m.display_name}</h2>
        <p>
          {m.roles.map((r) => r.name).join(" · ") || "Member"} · {m.status}
        </p>
        {m.bio && <p>{m.bio}</p>}
        <small>{[m.team, m.event_name].filter(Boolean).join(" · ")}</small>
        {dir.contacts.find((v) => v.user_id === m.user_id)?.contact}
        {m.user_id !== me.user_id && m.status === "active" && (
          <details>
            <summary>
              {link?.confirmed
                ? "Family member"
                : link
                  ? "Family request"
                  : "Family link"}
            </summary>
            <p>Both people must agree. Linking never shares messages.</p>
            {!link ? (
              <button disabled={busy} onClick={() => family("request")}>
                Request link
              </button>
            ) : (
              <>
                {!link.confirmed && link.recipient === me.user_id && (
                  <button disabled={busy} onClick={() => family("accept")}>
                    Accept link
                  </button>
                )}
                <button
                  disabled={busy}
                  className="outline"
                  onClick={() => family("remove")}
                >
                  Remove link
                </button>
              </>
            )}
          </details>
        )}
        {actions(me, m).length > 0 && (
          <>
            {m.status === "active" && (
              <fieldset disabled={busy}>
                <legend>Roles</legend>
                {[
                  ...(owner ? ["Admin"] : []),
                  "Board",
                  "Coach",
                  "Parent",
                  "Student",
                  "Guest",
                  ...dir.custom.map((r) => r.name),
                ].map((label) => (
                  <label key={label}>
                    <input
                      type="checkbox"
                      checked={m.roles.some((r) => r.name === label)}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        if (
                          label === "Admin" &&
                          !confirm("Change administrator access?")
                        )
                          return;
                        save(
                          () =>
                            client.rpc("set_assignment", {
                              w,
                              subject: m.user_id,
                              label,
                              enabled,
                            }),
                          "Roles saved",
                        );
                      }}
                    />
                    {label}
                  </label>
                ))}
              </fieldset>
            )}
            {actions(me, m).map((desired) => (
              <button
                key={desired}
                disabled={busy}
                className="outline"
                onClick={() => {
                  if (confirm("Set " + m.display_name + " to " + desired + "?"))
                    save(
                      () =>
                        client.rpc("change_member", {
                          w,
                          subject_id: m.user_id,
                          desired,
                        }),
                      "Access updated",
                    );
                }}
              >
                {desired === "active"
                  ? "Restore access"
                  : desired === "suspended"
                    ? "Suspend"
                    : "Revoke access"}
              </button>
            ))}
          </>
        )}
      </section>
    );
  }
  return (
    <div
      className="shell"
      data-compact={compact}
      data-accent={accent === "workspace" ? space.accent : accent}
    >
      <aside>
        <Brand />
        <Resize />
        <Palette dir={dir} titles={titles} switchTo={switchTo} visit={visit} />
        <select
          aria-label="Workspace"
          disabled={busy}
          value={w}
          onChange={(e) => switchTo(e.target.value)}
        >
          {spaces.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <nav data-expanded={expanded}>
          {titles.map((title, index) => {
            const Icon = icons[index];
            return (
              <button
                key={title}
                disabled={busy}
                data-extra={index >= 5}
                className="quiet"
                aria-label={title}
                title={title}
                aria-current={title === tab ? "page" : undefined}
                onClick={() => {
                  go(title);
                  select("");
                }}
              >
                <Icon />
                <span>{title}</span>
                {title === "Notifications" && notifications.badge && (
                  <strong aria-label="New updates">●</strong>
                )}
              </button>
            );
          })}
          <button
            className="quiet more-nav"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            <Ellipsis />
            {expanded ? "Less" : "More"}
          </button>
        </nav>
        <footer>
          <Theme />
          {signout}
        </footer>
      </aside>
      <main>
        <header>
          <span>{space.name}</span>
          <button
            className="quiet"
            aria-label="My profile"
            onClick={() => go("Profile")}
          >
            <Avatar icon={me.avatar} name={me.display_name} />
          </button>
        </header>
        {tab === "Home" ? (
          <Home client={client} dir={dir} visit={visit} />
        ) : tab === "Handbook" ? (
          <Handbook client={client} dir={dir} />
        ) : tab === "Notifications" ? (
          <Notifications
            client={client}
            dir={dir}
            visit={visit}
            inbox={notifications}
            thread={(channel, root) => go("Messages", { channel, root })}
          />
        ) : tab === "Forms" ? (
          <Forms client={client} dir={dir} />
        ) : tab === "Polls" ? (
          <Polls client={client} dir={dir} />
        ) : tab === "Search and saved" ? (
          <SearchView
            client={client}
            dir={dir}
            visit={visit}
            key={focus}
            initial={focus}
          />
        ) : tab === "Members" ? (
          <div className="split" data-detail={!!person}>
            <article>
              <h1>
                Members <small>{members.length}</small>
              </h1>
              <div className="tools">
                <label>
                  <Search />
                  <input
                    ref={input}
                    aria-label="Search members"
                    placeholder="Search members"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                <select
                  aria-label="Filter role"
                  value={role}
                  onChange={(e) => filter(e.target.value)}
                >
                  <option value="">All roles</option>
                  {Array.from(
                    new Set(members.flatMap((m) => m.roles.map((r) => r.name))),
                  )
                    .sort()
                    .map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                </select>
              </div>
              <div className="tools">
                {(["team", "event_name"] as const).map((k) => {
                  const options = Array.from(
                    new Set(members.map((m) => m[k]).filter(Boolean)),
                  );
                  return options.length ? (
                    <select
                      key={k}
                      aria-label={k === "team" ? "Filter team" : "Filter event"}
                      value={k === "team" ? team : event}
                      onChange={(e) =>
                        (k === "team" ? setTeam : setEvent)(e.target.value)
                      }
                    >
                      <option value="">
                        {k === "team" ? "All teams" : "All events"}
                      </option>
                      {options.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  ) : null;
                })}
              </div>
              {visible.map((m) => (
                <button
                  className="row"
                  key={m.user_id}
                  aria-expanded={selected === m.user_id}
                  onClick={() => select(m.user_id)}
                >
                  <Avatar icon={m.avatar} name={m.display_name} />
                  <span>
                    {m.display_name}
                    <small>
                      {m.roles.map((r) => r.name).join(", ") || "Member"}
                    </small>
                  </span>
                  {m.status === "active" &&
                    presence.here.includes(m.user_id) && <small>Online</small>}
                  {m.status !== "active" && <small>{m.status}</small>}
                  <ChevronRight />
                </button>
              ))}
              {!visible.length && <p>No members match these filters.</p>}
            </article>
            {person && details(person)}
          </div>
        ) : tab === "Messages" ? (
          <Messages
            key={discussion?.channel}
            client={client}
            dir={dir}
            discussion={discussion}
          />
        ) : tab === "Resources" ? (
          <Resources
            key={w}
            client={client}
            w={w}
            discuss={(target) => go("Messages", target)}
          />
        ) : tab === "Tasks" ? (
          <Board
            discuss={(channel, root) => go("Messages", { channel, root })}
            key={w + focus}
            client={client}
            dir={dir}
            kind="Tasks"
            focus={focus}
          />
        ) : tab === "Calendar" ? (
          <Board
            discuss={(channel, root) => go("Messages", { channel, root })}
            key={w + "events" + focus}
            client={client}
            dir={dir}
            kind="Events"
            focus={focus}
          />
        ) : tab === "Profile" ? (
          <article>
            <h1>My profile</h1>
            <details className="personal" open>
              <summary>Preferences on this device</summary>
              <label>
                <input
                  type="checkbox"
                  checked={presence.visible}
                  onChange={(e) => presence.share(e.target.checked)}
                />
                Show me online in the directory
              </label>
              <small>
                Only active members of this workspace can see this status. Room
                activity is separate.
              </small>
              <label>
                Personal accent
                <select
                  value={accent}
                  onChange={(e) => {
                    localStorage.setItem(prefKey, e.target.value);
                    setAccent(e.target.value);
                  }}
                >
                  <option value="workspace">Use workspace color</option>
                  <option value="indigo">Indigo</option>
                  <option value="teal">Teal</option>
                  <option value="berry">Berry</option>
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={compact}
                  onChange={(e) => {
                    setCompact(e.target.checked);
                    localStorage.setItem(
                      prefKey + ":compact",
                      e.target.checked ? "yes" : "no",
                    );
                  }}
                />
                Compact spacing
              </label>
            </details>
            <form
              onSubmit={(e) => {
                const get = field(e);
                save(
                  () =>
                    client
                      .from("memberships")
                      .update({
                        display_name: get("name"),
                        bio: get("bio"),
                        team: get("team"),
                        event_name: get("event"),
                        avatar: get("avatar"),
                      })
                      .eq("workspace_id", w)
                      .eq("user_id", me.user_id)
                      .select("user_id")
                      .single(),
                  "Profile saved",
                );
              }}
            >
              <label>
                Display name
                <input
                  name="name"
                  defaultValue={me.display_name}
                  required
                  maxLength={80}
                />
              </label>
              <label>
                About me
                <textarea name="bio" defaultValue={me.bio} maxLength={400} />
              </label>
              <label>
                Avatar
                <select name="avatar" defaultValue={me.avatar}>
                  <option value="">Initials</option>
                  {["🌊", "🎙️", "📚", "🏆", "🎭", "🦉"].map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
              <label>
                Team
                <input name="team" maxLength={60} defaultValue={me.team} />
              </label>
              <label>
                Event
                <input
                  name="event"
                  maxLength={60}
                  defaultValue={me.event_name}
                />
              </label>
              <button disabled={busy}>Save profile</button>
            </form>
            <form
              onSubmit={(e) => {
                const get = field(e);
                save(
                  () =>
                    client.from("contacts").upsert({
                      workspace_id: w,
                      user_id: me.user_id,
                      contact: get("contact"),
                      visibility: get("visibility"),
                    }),
                  "Privacy saved",
                );
              }}
            >
              <h2>Contact privacy</h2>
              <label>
                Contact details
                <input
                  maxLength={150}
                  name="contact"
                  defaultValue={mine?.contact}
                />
              </label>
              <label>
                Who can see my contact details
                <select
                  name="visibility"
                  defaultValue={mine?.visibility ?? "private"}
                >
                  <option value="private">Only me</option>
                  <option value="family">Confirmed family</option>
                  <option value="workspace">Workspace members</option>
                </select>
              </label>
              <button disabled={busy}>Save privacy</button>
            </form>
            {dir.links.map((l) => {
              const id = l.recipient === me.user_id ? l.requester : l.recipient;
              const person = members.find((m) => m.user_id === id);
              return (
                <button
                  className="quiet"
                  key={id}
                  onClick={() => {
                    select(id);
                    go("Members");
                  }}
                >
                  {l.confirmed ? "Family" : "Family request"} ·{" "}
                  {person?.display_name || "Unavailable"}
                </button>
              );
            })}
            {invitations}
            <Applications client={client} />
            <div className="mobile">
              <Theme />
              {signout}
            </div>
          </article>
        ) : (
          admin && (
            <article>
              <h1>Administration</h1>
              <Metrics key={w} client={client} w={w} />
              <Review client={client} dir={dir} />
              <Applications client={client} w={w} />
              <form
                onSubmit={(e) => {
                  const get = field(e);
                  save(
                    () => client.rpc("invite", { w, address: get("email") }),
                    "Invitation available in the recipient’s account for seven days.",
                  );
                }}
              >
                <h2>
                  <MailPlus /> Invite a member
                </h2>
                <p>
                  For existing accounts with adult verification in this
                  workspace. Invitations appear in Profile.
                </p>
                <label>
                  Email address
                  <input type="email" name="email" required />
                </label>
                <button disabled={busy}>Create invitation</button>
              </form>
              {owner && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const data = new FormData(e.currentTarget);
                    save(
                      () =>
                        client.rpc("configure_role", {
                          w,
                          label: data.get("label"),
                          permissions: data.getAll("permission"),
                        }),
                      "Custom role saved",
                    );
                  }}
                >
                  <h2>Custom roles</h2>
                  <select
                    aria-label="Edit custom role"
                    value={label}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="">New role</option>
                    {dir.custom.map((r) => (
                      <option key={r.name}>{r.name}</option>
                    ))}
                  </select>
                  <fieldset key={label}>
                    <label>
                      Role name
                      <input
                        required
                        maxLength={50}
                        readOnly={!!label}
                        defaultValue={label}
                        name="label"
                      />
                    </label>
                    {["channels", "pins", "broadcast"].map((k) => (
                      <label className="check" key={k}>
                        <input
                          type="checkbox"
                          name="permission"
                          defaultChecked={preset?.grants?.includes(k)}
                          value={k}
                        />
                        {k === "channels"
                          ? "Create channels"
                          : k === "pins"
                            ? "Manage pins"
                            : "Mention channel"}
                      </label>
                    ))}
                  </fieldset>
                  <button disabled={busy}>Save custom role</button>
                </form>
              )}
              {owner && (
                <form
                  onSubmit={(e) => {
                    const get = field(e);
                    save(
                      () =>
                        client.rpc("configure_workspace", {
                          w,
                          title: get("name"),
                          color: get("color"),
                        }),
                      "Workspace saved",
                    );
                  }}
                >
                  <h2>
                    <ShieldCheck /> Workspace settings
                  </h2>
                  <label>
                    Workspace name
                    <input
                      name="name"
                      maxLength={90}
                      required
                      defaultValue={space.name}
                    />
                  </label>
                  <label>
                    Accent
                    <select name="color" defaultValue={space.accent}>
                      {["indigo", "teal", "berry"].map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <button disabled={busy}>Save workspace</button>
                </form>
              )}
            </article>
          )
        )}
      </main>
    </div>
  );
}
