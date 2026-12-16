import { createClient } from "@supabase/supabase-js";
import { validConfig, type Workspace, type Member, type Role } from "./model";
export function connect() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
  if (!validConfig(url, key)) return null;
  return createClient(url, key, {
    auth: { flowType: "pkce", detectSessionInUrl: false },
  });
}
export type Client = NonNullable<ReturnType<typeof connect>>;
export async function load(db: Client, user: string, preferred: string) {
  const { data: identity, error } = await db.auth.getUser();
  if (error || identity.user?.id !== user)
    throw Error("Session verification failed.");
  const { data } = await db
    .from("workspaces")
    .select("id,name,accent")
    .order("name")
    .throwOnError();
  const spaces: Workspace[] = data || [];
  const space = spaces.find((w) => w.id === preferred) ?? spaces[0];
  if (!space) return null;
  const { data: rows } = await db
    .from("memberships")
    .select(
      "user_id,display_name,avatar,team,event_name,bio,status,assignments(roles(id,name,kind,grants))",
    )
    .eq("workspace_id", space.id)
    .order("display_name")
    .order("user_id")
    .returns<(Omit<Member, "roles"> & { assignments: { roles: Role }[] })[]>()
    .throwOnError();
  const members: Member[] = (rows || []).map(({ assignments, ...m }) => ({
    ...m,
    roles: assignments.map((a) => a.roles),
  }));
  const me = members.find((m) => m.user_id === user && m.status === "active");
  if (!me) throw Error("Workspace unavailable.");
  const [roles, contacts, links] = await Promise.all([
    db
      .from("roles")
      .select("id,name,kind,grants")
      .eq("workspace_id", space.id)
      .order("name")
      .returns<Role[]>()
      .throwOnError(),
    db
      .from("contacts")
      .select("user_id,contact,visibility")
      .eq("workspace_id", space.id)
      .throwOnError(),
    db
      .from("family_links")
      .select("requester,recipient,confirmed")
      .eq("workspace_id", space.id)
      .throwOnError(),
  ]);
  return {
    spaces,
    space,
    members,
    me,
    roles: roles.data,
    custom: roles.data.filter((r) => r.kind === "custom"),
    contacts: contacts.data,
    links: links.data,
  };
}
export type Directory = NonNullable<Awaited<ReturnType<typeof load>>>;
