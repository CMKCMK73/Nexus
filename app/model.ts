export type Role = {
  id: string;
  name: string;
  kind: string;
  grants?: string[];
};
export type Member = {
  user_id: string;
  avatar: string;
  team: string;
  event_name: string;
  display_name: string;
  bio: string;
  status: string;
  roles: Role[];
};
export type Workspace = { id: string; name: string; accent: string };
export function power(m: Member) {
  if (m.status !== "active") return 0;
  return m.roles.some((r) => r.kind === "owner")
    ? 3
    : m.roles.some((r) => r.kind === "admin")
      ? 2
      : 1;
}
export function actions(me: Member, m: Member) {
  const rank = power(me);
  if (
    rank < 2 ||
    me.user_id === m.user_id ||
    rank <= power({ ...m, status: "active" })
  )
    return [];
  if (m.status === "active") return ["suspended", "revoked"];
  if (m.status === "suspended") return ["active", "revoked"];
  return [];
}
export function filterMembers(list: Member[], query: string, role: string) {
  const term = query.trim().toLowerCase();
  return list.filter(
    (m) =>
      m.display_name.toLowerCase().includes(term) &&
      (!role || m.roles.some((r) => r.name === role)),
  );
}
export function validConfig(url: string, key: string) {
  return (
    (url === "https://nfghvsuawjftwgnhngox.supabase.co" &&
      /^sb_publishable_[\w-]+$/.test(key)) ||
    (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url) &&
      key.length > 10 &&
      !key.startsWith("sb_secret_"))
  );
}

export function allowed(m: Member, key: string) {
  return (
    power(m) > 1 ||
    (power(m) > 0 && m.roles.some((r) => r.grants?.includes(key)))
  );
}
