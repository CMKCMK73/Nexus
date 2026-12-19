import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { grantStore } from "../app/server/grants";
import { viewerMetadata, fileScope } from "../app/server/viewer";
import { driveConsent } from "../app/server/consent";
import { createHash, randomBytes, randomUUID } from "node:crypto";
test("adult workspace lifecycle", async ({ browser }) => {
  test.setTimeout(240000);
  const status = JSON.parse(
    execFileSync("supabase", ["status", "-o", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
  if (status.API_URL !== "http://127.0.0.1:54321")
    throw Error("Local Auth required");
  const make = (key: string) =>
    createClient(status.API_URL, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  const admin = make(status.SERVICE_ROLE_KEY);
  const pub = () => make(status.PUBLISHABLE_KEY || status.ANON_KEY);
  const password = randomUUID() + "aA2!";
  async function adult() {
    const email = randomUUID() + "@example.test";
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error || !data.user) throw Error("Local fixture creation failed");
    return { email, id: data.user.id };
  }
  const a = await adult(),
    b = await adult(),
    c = await adult();
  const w = randomUUID(),
    x = randomUUID();
  function sql(statement: string) {
    execFileSync(
      "docker",
      [
        "exec",
        "-i",
        "supabase_db_Nexus",
        "psql",
        "-U",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      { input: statement },
    );
  }
  sql(`begin;
 insert into workspaces(id,name) values ('${w}','Coastal Debate'),('${x}','Workshop');
 insert into memberships(workspace_id,user_id,display_name,status,adult_verified_at)
 values ('${w}','${a.id}','River Lane','active',now()),('${x}','${a.id}','River','active',now()),('${x}','${c.id}','Morgan Park','active',now());
 insert into assignments select workspace_id,'${a.id}',id from roles where workspace_id in ('${w}','${x}') and kind='owner';
 insert into nexus_private.clearances(workspace_id,user_id) values('${w}','${b.id}'); commit;`);
  const url = "http://127.0.0.1:3000";
  const desktopContext = await browser.newContext({
    viewport: { width: 1220, height: 800 },
    colorScheme: "light",
  });
  const desktop = await desktopContext.newPage();
  const mobileContext = await browser.newContext({
    viewport: { width: 375, height: 760 },
    colorScheme: "dark",
  });
  const mobile = await mobileContext.newPage();
  const member = pub(),
    owner = pub();
  async function audit(page: typeof desktop, label: string) {
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    const issues = result.violations.map((v) => ({
      rule: v.id,
      target: v.nodes[0].target,
    }));
    console.log(label, issues);
    expect.soft(issues).toEqual([]);
  }
  const received: string[] = [];
  const setupAddress = randomUUID() + "@example.test";
  let setupId: string | undefined;
  try {
    for (const [client, user] of [
      [member, b],
      [owner, a],
    ] as const) {
      const { error } = await client.auth.signInWithPassword({
        email: user.email,
        password,
      });
      expect(error).toBeNull();
    }
    expect((await pub().from("workspaces").select("id")).error).toBeTruthy();
    expect((await member.from("workspaces").select("id")).data).toEqual([]);
    expect(
      (await owner.rpc("invite", { w, address: c.email })).error,
    ).toBeTruthy();
    for (const [page, user] of [
      [desktop, a],
      [mobile, b],
    ] as const) {
      if (page === mobile)
        page.on("websocket", (socket) =>
          socket.on("framereceived", ({ payload }) => {
            if (!socket.url().includes("realtime")) return;
            const msg = JSON.parse(String(payload));
            if (
              msg.event === "postgres_changes" &&
              msg.payload.data.table === "messages"
            )
              received.push(msg.payload.data.record.conversation_id);
          }),
        );
      await page.goto(url);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.getByLabel("Email address").waitFor();
      await audit(page, "login");
      await page.getByLabel("Email address").fill(user.email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
    }
    await expect(mobile.getByText("Your invitations")).toBeVisible();
    expect(
      (await member.from("access_versions").select("account")).data?.some(
        (row) => row.account === a.id,
      ),
    ).toBe(false);
    await desktop.getByLabel("Workspace", { exact: true }).selectOption(x);
    await expect(desktop.getByLabel("Workspace", { exact: true })).toHaveValue(
      x,
    );
    await expect(
      desktop.getByLabel("Workspace", { exact: true }),
    ).toBeEnabled();
    await desktop.locator("nav").getByText("Members", { exact: true }).click();
    await expect(desktop.getByText("Morgan Park")).toBeVisible();
    await desktop.getByLabel("Workspace", { exact: true }).selectOption(w);
    await expect(desktop.getByLabel("Workspace", { exact: true })).toHaveValue(
      w,
    );
    await expect(
      desktop.getByLabel("Workspace", { exact: true }),
    ).toBeEnabled();
    await desktop.locator("nav").getByText("Members", { exact: true }).click();
    await expect(desktop.getByText("River Lane")).toBeVisible();
    await desktop.getByLabel("Collapse sidebar").click();
    await desktop.getByLabel("Expand sidebar").click();
    await desktop.keyboard.press("Control+k");
    await desktop
      .getByLabel("Find a member, workspace or page")
      .fill("Administration");
    await desktop.keyboard.press("Enter");
    await desktop.getByLabel("Email address").fill(b.email);
    await audit(desktop, "admin");
    await desktop.getByText("Create invitation").click();
    await expect(desktop.getByRole("status")).toContainText(
      "Invitation available",
    );
    await mobile.getByText("Refresh").click();
    await mobile.getByLabel("Display name").fill("Ellis West");
    await mobile.getByText("Accept invitation").click();
    await mobile.locator("nav").getByText("Members", { exact: true }).click();
    await expect(mobile.getByText("River Lane")).toBeVisible();
    expect((await member.from("workspaces").select("id")).data).toEqual([
      { id: w },
    ]);
    expect(
      (await member.from("memberships").select("user_id").eq("workspace_id", x))
        .data,
    ).toEqual([]);
    expect(
      (
        await member.rpc("change_member", {
          w,
          subject_id: a.id,
          desired: "revoked",
        })
      ).error?.code,
    ).toBe("42501");
    expect(
      (
        await member.rpc("set_assignment", {
          w,
          subject: b.id,
          label: "Admin",
          enabled: true,
        })
      ).error?.code,
    ).toBe("42501");
    await mobile.locator("nav").getByText("More", { exact: true }).click();
    await mobile.getByText("Profile", { exact: true }).click();
    await mobile.getByLabel("About me").fill("Policy debate");
    await mobile.getByText("Save profile").click();
    await expect(mobile.getByRole("status")).toContainText("Profile saved");
    await mobile.getByLabel("Dismiss").click();
    await mobile
      .getByLabel("Contact details", { exact: true })
      .fill("Test contact");
    await mobile.getByLabel("Who can see").selectOption("family");
    await mobile.getByText("Save privacy").click();
    await expect(mobile.getByRole("status")).toContainText("Privacy saved");
    await mobile.getByLabel("Dismiss").click();
    await member
      .rpc("family", { w, person: a.id, operation: "request" })
      .throwOnError();
    expect(
      (await member.rpc("family", { w, person: a.id, operation: "accept" }))
        .error?.code,
    ).toBe("42501");
    expect((await owner.from("contacts").select("contact")).data).toEqual([]);
    await owner
      .rpc("family", { w, person: b.id, operation: "accept" })
      .throwOnError();
    expect((await owner.from("contacts").select("contact")).data).toEqual([
      { contact: "Test contact" },
    ]);
    await member
      .rpc("family", { w, person: a.id, operation: "remove" })
      .throwOnError();
    expect((await owner.from("contacts").select("contact")).data).toEqual([]);
    const role = { w, label: "Organizer", permissions: ["channels"] };
    expect((await member.rpc("configure_role", role)).error?.code).toBe(
      "42501",
    );
    await desktop.getByLabel("Role name").fill(role.label);
    await desktop.getByLabel("Create channels").click();
    await desktop.getByText("Save custom role").click();
    await expect(desktop.getByRole("status")).toContainText(
      "Custom role saved",
    );
    const channel = { w, title: "Practice", restricted: true, people: [] };
    expect((await member.rpc("new_channel", channel)).error?.code).toBe(
      "42501",
    );
    await owner
      .rpc("set_assignment", {
        w,
        subject: b.id,
        label: role.label,
        enabled: true,
      })
      .throwOnError();
    await member.rpc("new_channel", channel).throwOnError();
    await owner
      .rpc("configure_role", { ...role, permissions: [] })
      .throwOnError();
    expect(
      (await member.rpc("new_channel", { ...channel, title: "Extra" })).error
        ?.code,
    ).toBe("42501");
    await audit(mobile, "profile");
    const online = async () =>
      (await owner.rpc("workspace_presence", { w, tab: a.id, visible: false }))
        .data;
    expect(await online()).toEqual([]);
    await mobile.getByLabel("Show me online").check();
    await expect.poll(online).toEqual([{ member_id: b.id }]);
    expect(
      (
        await member.rpc("workspace_presence", {
          w: x,
          tab: b.id,
          visible: true,
        })
      ).error?.code,
    ).toBe("42501");
    await mobile.getByLabel("Show me online").uncheck();
    await expect.poll(online).toEqual([]);
    await mobile.getByLabel("Personal accent").selectOption("teal");
    await mobile.getByLabel("Compact spacing").check();
    await mobile.getByLabel("Theme").last().selectOption("dark");
    await mobile.reload();
    await expect(mobile.locator(".shell")).toHaveAttribute(
      "data-compact",
      "true",
    );
    await expect(mobile.locator(".shell")).toHaveAttribute(
      "data-accent",
      "teal",
    );
    await desktop.reload();
    await desktop.locator("nav").getByText("Members", { exact: true }).click();
    await desktop.getByText("Ellis West").click();
    await expect(desktop.getByText("Policy debate")).toBeVisible();
    await desktop.getByLabel("Coach").click();
    await expect(desktop.getByLabel("Coach")).toBeChecked();
    await expect(desktop.getByRole("status")).toContainText("Roles saved");
    await desktop.getByLabel("Dismiss").click();
    await mobile.locator("nav").getByText("Members", { exact: true }).click();
    await expect(mobile.getByText("River Lane")).toBeVisible();
    for (const [name, page] of [
      ["desktop", desktop],
      ["mobile", mobile],
    ] as const) {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await audit(page, "directory");
      await page.screenshot({ path: "test-results/" + name + ".png" });
    }
    await desktop
      .getByRole("button", { name: "Messages", exact: true })
      .click();
    await desktop.getByText("New channel").click();
    await desktop.getByLabel("Channel name").fill("general");
    await desktop.getByText("Create channel").click();
    await expect(desktop.getByText("Live", { exact: true })).toBeVisible();
    const channels = await member.rpc("channels", { w });
    const general = channels.data.find(
      (room: { name: string }) => room.name === "general",
    ).id;
    const settings = {
      c: general,
      title: "general",
      section: "Club",
      details: "Open discussion",
      closed: false,
      limited: true,
      until_time: null,
      ordering: 1,
    };
    expect((await member.rpc("room_settings", settings)).error?.code).toBe(
      "42501",
    );
    const queued = {
      w,
      c: general,
      token: randomUUID(),
      content: "Scheduled test",
      root: null,
      delivery: new Date(Date.now() + 3600000).toISOString(),
    };
    await member.rpc("schedule_post", queued).throwOnError();
    await member.rpc("schedule_post", queued).throwOnError();
    expect((await owner.from("outbox").select("body")).data).toEqual([]);
    await owner.rpc("room_settings", settings).throwOnError();
    sql(
      `update public.outbox set due=now() where id='${queued.token}';select nexus_private.deliver();`,
    );
    expect((await member.from("outbox").select("state")).data).toEqual([
      { state: "blocked" },
    ]);
    await member.from("outbox").delete().eq("id", queued.token).throwOnError();
    const blocked = {
      w,
      c: general,
      token: randomUUID(),
      content: "not allowed",
    };
    expect((await member.rpc("post_message", blocked)).error?.code).toBe(
      "42501",
    );
    const postingRole = async (space: string) =>
      (
        await owner
          .from("roles")
          .select("id")
          .eq("workspace_id", space)
          .eq("kind", "coach")
          .single()
      ).data!.id;
    const crossTenant = { ...settings, posters: [await postingRole(x)] };
    expect((await owner.rpc("update_channel", crossTenant)).error?.code).toBe(
      "42501",
    );
    const grant = { ...settings, posters: [await postingRole(w)] };
    expect((await member.rpc("update_channel", grant)).error?.code).toBe(
      "42501",
    );
    await owner.rpc("update_channel", grant).throwOnError();
    const mayPost = async () =>
      (await member.rpc("rooms", { w })).data.find(
        (r: { id: string }) => r.id === general,
      ).writable;
    expect(await mayPost()).toBe(true);
    await owner
      .rpc("update_channel", { ...settings, posters: [] })
      .throwOnError();
    expect(await mayPost()).toBe(false);
    await owner
      .rpc("update_channel", { ...grant, until_time: "2020-01-01T00:00:00Z" })
      .throwOnError();
    expect(await mayPost()).toBe(false);
    await owner
      .rpc("room_settings", { ...settings, limited: false, closed: true })
      .throwOnError();
    expect((await owner.rpc("post_message", blocked)).error?.code).toBe(
      "42501",
    );
    await owner
      .rpc("room_settings", { ...settings, limited: false })
      .throwOnError();
    expect((await owner.rpc("direct", { w, people: [c.id] })).error?.code).toBe(
      "42501",
    );
    const team = await owner
      .rpc("team_channel", { w, title: "Pair", people: [b.id] })
      .throwOnError();
    expect(
      (
        await member
          .from("conversations")
          .select("category")
          .eq("id", team.data)
          .single()
      ).data?.category,
    ).toBe("Teams");
    const secret = await owner.rpc("new_channel", {
      w,
      title: "leadership",
      restricted: true,
      people: [],
    });
    expect(secret.error).toBeNull();
    expect(
      (
        await member
          .from("conversations")
          .select("id")
          .neq("name", "Practice")
          .neq("name", "Pair")
      ).data,
    ).toEqual([{ id: general }]);
    const send = (c: string, content: string, token = randomUUID()) => ({
      w,
      c,
      content,
      token,
    });
    expect(
      (await member.rpc("post_message", send(secret.data, "deny"))).error?.code,
    ).toBe("42501");
    await owner.rpc("post_message", send(secret.data, "hidden")).throwOnError();
    expect((await member.from("messages").select("id")).data).toEqual([]);
    const teamUnread = async () =>
      (await member.rpc("channels", { w })).data.find(
        (r: { id: string }) => r.id === team.data,
      ).unread;
    const withdrawn = await owner
      .rpc("post_message", send(team.data, "Withdraw before opening"))
      .throwOnError();
    expect(await teamUnread()).toBe(true);
    await owner
      .rpc("revise", { mid: withdrawn.data, expected: 1, replacement: null })
      .throwOnError();
    expect(await teamUnread()).toBe(false);
    const editor = desktop.getByLabel("Message", { exact: true });
    await editor.fill("Persistent draft");
    const drafts = () =>
      owner
        .from("drafts")
        .select("body,token")
        .eq("conversation_id", general)
        .maybeSingle();
    await expect
      .poll(async () => (await drafts()).data?.body)
      .toBe("Persistent draft");
    expect((await member.from("drafts").select("body")).data).toEqual([]);
    const copy = await desktopContext.newPage();
    await copy.goto(url);
    await copy.getByRole("button", { name: "Messages", exact: true }).click();
    await copy.getByText("general", { exact: true }).click();
    await expect(copy.getByLabel("Message", { exact: true })).toHaveValue(
      "Persistent draft",
    );
    await copy.getByLabel("Message", { exact: true }).fill("Other version");
    await expect
      .poll(async () => (await drafts()).data?.body)
      .toBe("Other version");
    await copy.close();
    await editor.fill("My version");
    await expect(desktop.getByText("Load saved version")).toBeVisible();
    expect((await drafts()).data?.body).toBe("Other version");
    await desktop.getByText("Load saved version").click();
    await expect(editor).toHaveValue("Other version");
    await desktop
      .getByLabel("Message", { exact: true })
      .fill("Round begins at ten");
    await desktop.route(
      "**/rest/v1/rpc/send_to_channel",
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 650));
        await route.continue();
      },
      { times: 1 },
    );
    await desktop.getByLabel("Send", { exact: true }).click();
    await expect(desktop.locator(".pending-send")).toContainText(
      "Round begins at ten",
    );
    await expect(desktop.locator(".pending-send")).toHaveCount(0);
    await expect(
      desktop.locator(".post").getByText("Round begins at ten"),
    ).toBeVisible();
    await expect.poll(async () => (await drafts()).data).toBeNull();
    await mobile.getByRole("button", { name: "Messages", exact: true }).click();
    await expect(mobile.getByText("Unread")).toBeVisible();
    await mobile.getByText("general", { exact: false }).first().click();
    await expect(mobile.getByText("Live", { exact: true })).toBeVisible();
    await expect(
      mobile.locator(".post").getByText("Round begins at ten"),
    ).toBeVisible();
    await expect
      .poll(
        async () =>
          (await member.rpc("channels", { w })).data.find(
            (room: { id: string }) => room.id === general,
          )?.unread,
      )
      .toBe(false);
    await expect(mobile.getByText("New since last visit")).toBeVisible();
    expect(
      (await owner.from("read_states").select("user_id").eq("user_id", b.id))
        .data,
    ).toEqual([]);
    await mobile.getByLabel("Message", { exact: true }).fill("I will be there");
    await mobile.getByLabel("Send", { exact: true }).click();
    await expect(
      mobile.locator(".post").getByText("I will be there"),
    ).toBeVisible();
    await expect(
      desktop.locator(".post").getByText("I will be there"),
    ).toBeVisible();
    await owner
      .rpc("post_message", send(secret.data, "still hidden"))
      .throwOnError();
    expect(
      (await member.rpc("pulse", { c: secret.data, signal: "poll" })).error
        ?.code,
    ).toBe("42501");
    await mobile.getByLabel("Message", { exact: true }).fill("Hello");
    await expect(desktop.getByText("Ellis West typing…")).toBeVisible();
    await mobile
      .getByLabel("Mention", { exact: true })
      .selectOption("user:" + a.id);
    await mobile.getByLabel("Send", { exact: true }).click();
    await expect(desktop.getByText("Hello @River Lane")).toBeVisible();
    expect(
      (await member.rpc("post_message", send(general, "@[channel:all]"))).error
        ?.code,
    ).toBe("42501");
    expect(
      (
        await owner.rpc(
          "post_message",
          send(secret.data, "@[user:" + b.id + "]"),
        )
      ).error?.code,
    ).toBe("42501");
    await desktop.getByLabel("Message filter").selectOption("mentions");
    await expect(desktop.locator(".post")).toHaveCount(1);
    await desktop.getByLabel("Message filter").selectOption("all");
    await desktop.getByLabel("Attach Google Drive link").click();
    await desktop
      .getByLabel("Drive URL", { exact: true })
      .fill("https://example.org/file/d/invalid");
    await desktop.getByText("Insert reference").click();
    await expect(desktop.getByText(/Enter a valid HTTPS/)).toBeVisible();
    await desktop
      .getByLabel("Drive URL", { exact: true })
      .fill("https://docs.google.com/document/d/synthetic-test/edit");
    await desktop.getByText("Insert reference").click();
    await expect(desktop.getByLabel("Message", { exact: true })).toHaveValue(
      /Google Drive/,
    );
    await desktop.getByLabel("Message", { exact: true }).fill("");
    await desktop.route("**/api/drive", (route) => {
      const request = route.request();
      const json =
        request.method() === "GET"
          ? { state: "enabled" }
          : request.postDataJSON().action === "status"
            ? { state: "connected" }
            : {
                state: "ready",
                writable: true,
                connection: "fixture",
                files: [
                  {
                    id: "brief",
                    name: "Team notes",
                    mimeType: "application/vnd.google-apps.document",
                    folder: false,
                    canRename: true,
                  },
                ],
              };
      return route.fulfill({ json });
    });
    const composer = desktop.getByLabel("Message", { exact: true });
    await composer.fill("Unsent introduction");
    await desktop.getByLabel("Attach Google Drive link").click();
    const chooser = desktop.getByRole("dialog", { name: "Drive reference" });
    await chooser.getByText("All authorized files").click();
    await chooser.getByRole("searchbox").fill("Team");
    await chooser.getByRole("searchbox").press("Enter");
    await expect(chooser.getByText("New in Drive")).toHaveCount(0);
    await expect(chooser.getByText("Rename")).toHaveCount(0);
    await chooser.getByLabel("Attach Team notes").click();
    await expect(composer).toHaveValue(
      "Unsent introduction [Google Drive](https://docs.google.com/document/d/brief) ",
    );
    await composer.fill("");
    await desktop.unroute("**/api/drive");
    const same = send(general, "Concurrent retry");
    const results = await Promise.all([
      member.rpc("post_message", same),
      member.rpc("post_message", same),
    ]);
    expect(results[0].data).toBeTruthy();
    expect(results[1].data).toBe(results[0].data);
    await expect(mobile.getByText("Concurrent retry")).toHaveCount(1);
    expect(received).toContain(general);
    expect(received).not.toContain(secret.data);
    await mobile.context().setOffline(true);
    await mobile.getByLabel("Message", { exact: true }).fill("Saved draft");
    await mobile.getByLabel("Send", { exact: true }).click();
    await expect(mobile.getByText(/Send failed/)).toBeVisible();
    await owner.rpc("post_message", send(general, "While away")).throwOnError();
    await mobile.context().setOffline(false);
    await expect(mobile.getByText("While away")).toBeVisible();
    await mobile.getByLabel("Retry send").click();
    await expect(
      desktop.locator(".post").getByText("Saved draft"),
    ).toBeVisible();
    await expect(
      mobile.locator(".post").getByText("Saved draft"),
    ).toBeInViewport({
      ratio: 0.95,
    });
    for (const [name, page] of [
      ["desktop", desktop],
      ["mobile", mobile],
    ] as const) {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const scan = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      console.log(
        name,
        scan.violations.map((v) => [
          v.id,
          v.nodes
            .slice(0, 3)
            .map((n) => n.target.join(" "))
            .join(","),
        ]),
      );
      expect(scan.violations.map((v) => v.id)).toEqual([]);
      await page.screenshot({ path: "test-results/chat-" + name + ".png" });
    }
    const post = desktop
      .locator(".post")
      .filter({ hasText: "Concurrent retry" });
    const mobilePost = mobile
      .locator(".post")
      .filter({ hasText: "Concurrent retry" });
    await post.getByLabel("Message actions").click();
    await desktop.getByRole("dialog").getByText("Open message link").click();
    await expect(
      desktop.getByRole("dialog", { name: "Linked message" }),
    ).toContainText("Concurrent retry");
    await desktop
      .getByRole("dialog", { name: "Linked message" })
      .getByText("Close")
      .click();
    const restrictedId = (
      await owner
        .from("messages")
        .select("id")
        .eq("conversation_id", secret.data)
        .limit(1)
        .single()
    ).data!.id;
    expect(
      (
        await owner.rpc("forward_post", {
          mid: restrictedId,
          destination: general,
          token: randomUUID(),
        })
      ).error?.code,
    ).toBe("42501");
    await owner
      .rpc("forward_post", {
        mid: results[0].data,
        destination: secret.data,
        token: randomUUID(),
      })
      .throwOnError();
    await owner
      .rpc("set_participant", { c: secret.data, person: b.id, include: true })
      .throwOnError();
    expect(
      (await member.from("messages").select("id").eq("id", restrictedId)).data,
    ).toHaveLength(1);
    await owner
      .rpc("set_participant", { c: secret.data, person: b.id, include: false })
      .throwOnError();
    expect(
      (await member.from("messages").select("id").eq("id", restrictedId)).data,
    ).toHaveLength(0);
    await mobilePost.getByLabel("React", { exact: true }).click();
    await mobilePost.getByText("🎉", { exact: true }).click();
    await expect(post.getByText("🎉 1")).toBeVisible();
    await mobilePost.getByText("Reply", { exact: true }).click();
    await mobile.getByPlaceholder("Reply in thread").fill("Thread answer");
    await mobile.getByLabel("Send", { exact: true }).click();
    await expect(post.getByText("1 reply")).toBeVisible();
    await expect(post.getByText("1 unread in thread")).toBeVisible();
    await post.getByText("1 reply").click();
    await expect(
      desktop.locator(".post").getByText("Thread answer"),
    ).toBeVisible();
    await expect(
      desktop.locator(".post").getByText("Round begins at ten"),
    ).toHaveCount(0);
    await expect
      .poll(
        async () =>
          (await owner.from("thread_reads").select("root")).data?.length,
      )
      .toBe(1);
    const reply = (
      await owner
        .from("messages")
        .select("id")
        .eq("parent_id", results[0].data)
        .single()
    ).data!.id;
    expect(
      (
        await owner.rpc("revise", {
          mid: reply,
          expected: 1,
          replacement: "unauthorized",
        })
      ).error?.code,
    ).toBe("42501");
    expect(
      (await owner.rpc("read_thread", { parent: reply, seen: results[0].data }))
        .error?.code,
    ).toBe("42501");
    const target = mobile.locator(".post").filter({ hasText: "Thread answer" });
    await target.getByText("Edit", { exact: true }).click();
    await mobile
      .getByLabel("Edit text")
      .fill(
        "**Updated answer** [blocked](javascript:alert) ![image](https://example.org/test)",
      );
    await mobile.getByText("Save changes").click();
    await expect(
      desktop.locator(".prose strong", { hasText: "Updated answer" }),
    ).toBeVisible();
    await expect(desktop.locator(".prose a,.prose img")).toHaveCount(0);
    expect(
      (
        await member.rpc("revise", {
          mid: reply,
          expected: 1,
          replacement: "stale",
        })
      ).error,
    ).toBeTruthy();
    await mobile.getByText("History", { exact: true }).click();
    await expect(
      mobile.locator(".post").getByText("Thread answer"),
    ).toBeVisible();
    expect((await owner.from("revisions").select("version")).data).toEqual([]);
    await desktop.getByText("Thread · general").click();
    await expect(post.getByText(/unread in thread/)).toHaveCount(0);
    mobile.once("dialog", (d) => d.accept());
    await mobile
      .locator(".post")
      .filter({ hasText: "Updated answer" })
      .getByText("Delete", { exact: true })
      .click();
    await expect(desktop.getByText("Message deleted")).toBeVisible();
    await mobile.getByText("Thread · general").click();
    expect(
      (
        await owner.rpc("send_to_channel", {
          ...send(secret.data, "bad parent"),
          root: results[0].data,
        })
      ).error?.code,
    ).toBe("42501");
    await post.getByLabel("Save message").click();
    await expect(post.getByLabel("Save message")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await post.getByLabel("Pin message").click();
    await expect(post.getByLabel("Pin message")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      (
        await member.rpc("mark_message", {
          mid: results[0].data,
          category: "pin",
          enabled: false,
        })
      ).error?.code,
    ).toBe("42501");
    await expect(mobilePost.getByLabel("Pinned")).toBeVisible();
    await mobile.getByLabel("Message filter").selectOption("saved");
    await expect(mobile.getByText("No matching messages.")).toBeVisible();
    expect((await member.from("message_marks").select("kind")).data).toEqual([
      { kind: "pin" },
    ]);
    await mobile.getByLabel("Message filter").selectOption("pin");
    await expect(mobile.getByText("Concurrent retry")).toBeVisible();
    await desktop.getByLabel("Message filter").selectOption("saved");
    await expect(desktop.locator(".post")).toHaveCount(1);
    await desktop.getByLabel("Message filter").selectOption("all");
    await desktop.getByLabel("Search channel").fill("begins");
    await desktop.getByLabel("Find messages").click();
    await expect(
      desktop.locator(".post").getByText("Round begins at ten"),
    ).toBeVisible();
    await expect(desktop.locator(".post")).toHaveCount(1);
    await desktop.getByLabel("Message filter").selectOption("all");
    await desktop.getByLabel("Search channel").fill("");
    await desktop
      .getByLabel("Message", { exact: true })
      .fill("Send this later");
    await desktop.getByRole("button", { name: "Scheduled messages" }).click();
    await desktop.getByLabel("Send at (local time)").fill(
      await desktop.evaluate(() => {
        const d = new Date(Date.now() + 3600000);
        return new Date(+d - d.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 16);
      }),
    );
    await desktop.getByText("Schedule send").click();
    await expect(desktop.getByText("Cancel delivery")).toBeVisible();
    await desktop
      .getByRole("dialog")
      .getByText("Close", { exact: true })
      .click();
    sql(
      `update public.outbox set due=now() where workspace_id='${w}' and sender='${a.id}';select nexus_private.deliver();select nexus_private.deliver();`,
    );
    await expect(
      desktop.locator(".post").getByText("Send this later", { exact: true }),
    ).toBeVisible();
    expect(
      (await owner.from("messages").select("id").eq("body", "Send this later"))
        .data,
    ).toHaveLength(1);
    await mobile.getByLabel("Message filter").selectOption("all");
    await expect(
      mobile.locator(".post").getByText("Send this later"),
    ).toBeVisible();
    await mobile.context().setOffline(true);
    sql(`begin;set local request.jwt.claim.sub='${a.id}';
    insert into messages(workspace_id,conversation_id,sender,request_id,body)
    select '${w}','${general}','${a.id}',gen_random_uuid(),'Catch up '||i from generate_series(1,55) i;commit;`);
    expect(
      (await owner.rpc("post_message", send(general, "Rate limited"))).error
        ?.message,
    ).toBe("Slow down");
    sql(
      `update public.messages set created_at=created_at-interval '30 seconds' where workspace_id='${w}' and body like 'Catch up %'`,
    );
    await mobile.context().setOffline(false);
    await expect(
      mobile.locator(".post").filter({ hasText: "Catch up " }),
    ).toHaveCount(55, { timeout: 20000 });
    await expect(
      mobile.locator(".post").getByText("Round begins at ten"),
    ).toHaveCount(1);
    const tabs = desktop.getByRole("group", { name: "Channel tabs" });
    await tabs.getByRole("button", { name: "Tasks", exact: true }).click();
    await audit(desktop, "tasks");
    await desktop.getByLabel("Task title").fill("Bring ballots");
    await desktop
      .getByRole("combobox", { name: "Priority", exact: true })
      .selectOption("High");
    await desktop.getByText("Assign members", { exact: true }).click();
    await desktop.locator(".new-item").getByLabel("Ellis West").check();
    await desktop.locator(".new-item").getByLabel("River Lane").check();
    await desktop
      .getByLabel("Google Drive link (optional)")
      .fill("https://docs.google.com/document/d/ballots/edit");
    await desktop.getByText("Add task").click();
    const taskRow = desktop
      .locator(".work-item")
      .filter({ hasText: "Bring ballots" });
    await expect(taskRow).toContainText("High priority");
    await expect(taskRow.getByRole("link")).toHaveAttribute(
      "href",
      "https://docs.google.com/document/d/ballots",
    );
    await mobile.getByLabel("Channel view").selectOption("Tasks");
    await mobile.getByLabel("Task filter").selectOption("Assigned to me");
    await mobile.getByLabel("Task layout").selectOption("Board");
    await mobile
      .getByLabel("Status for Bring ballots")
      .selectOption("In progress");
    await expect(desktop.getByLabel("Status for Bring ballots")).toHaveValue(
      "In progress",
    );
    await audit(mobile, "assigned board");
    const createdTask = await member
      .from("channel_items")
      .select("id,revision")
      .eq("title", "Bring ballots")
      .single();
    expect(createdTask.data?.revision).toBe(2);
    expect(
      (
        await member
          .from("channel_items")
          .update({ stage: "Done" })
          .eq("id", createdTask.data!.id)
          .eq("revision", 1)
          .select("id")
      ).data,
    ).toEqual([]);
    expect(
      (
        await owner.from("channel_items").insert({
          workspace_id: w,
          conversation_id: secret.data,
          author: a.id,
          kind: "Tasks",
          title: "Private",
          assignees: [b.id],
        })
      ).error?.code,
    ).toBe("42501");
    expect(
      (
        await owner.from("channel_items").insert({
          workspace_id: w,
          conversation_id: general,
          author: a.id,
          kind: "Tasks",
          title: "Invalid",
          assignees: [c.id],
        })
      ).error?.code,
    ).toBe("42501");
    await desktop.getByLabel("Bring ballots", { exact: true }).click();
    await expect(
      desktop.getByLabel("Bring ballots", { exact: true }),
    ).toBeChecked();
    await expect(
      mobile.getByLabel("Bring ballots", { exact: true }),
    ).toBeChecked();
    await tabs.getByRole("button", { name: "Events", exact: true }).click();
    await desktop.getByLabel("Event title").fill("Practice round");
    await desktop.getByLabel("Starts at").fill("2027-04-01T12:30");
    await desktop.getByText("Add event").click();
    await expect(desktop.getByText("Practice round")).toBeVisible();
    await tabs.getByRole("button", { name: "Messages", exact: true }).click();
    await mobile.getByLabel("Channel view").selectOption("Members");
    await expect(
      mobile.locator(".channelBoard").getByText("River Lane"),
    ).toBeVisible();
    await mobile.getByLabel("Channel view").selectOption("Customize");
    await mobile.locator(".channelBoard").getByText("Resources").click();
    await expect(
      mobile.getByLabel("Channel view").locator('option[value="resources"]'),
    ).toHaveCount(0);
    await desktop.getByLabel("Conversation details").click();
    await desktop.getByText("Favorite", { exact: true }).click();
    await expect(desktop.getByText("Favorites", { exact: true })).toBeVisible();
    await desktop.getByText("Direct message", { exact: true }).click();
    await desktop.getByLabel("Ellis West").check();
    await desktop.getByText("Open conversation").click();
    await expect(desktop.getByPlaceholder("Message Ellis West")).toBeVisible();
    const dm = (await member.rpc("direct", { w, people: [a.id] })).data;
    expect(dm).toBeTruthy();
    expect((await owner.rpc("direct", { w, people: [b.id] })).data).toBe(dm);
    await desktop
      .getByLabel("Message", { exact: true })
      .fill("Private practice");
    await desktop.getByLabel("Send", { exact: true }).click();
    await expect
      .poll(
        async () =>
          (
            await member
              .from("messages")
              .select("body")
              .eq("conversation_id", dm)
          ).data,
      )
      .toEqual([{ body: "Private practice" }]);
    const library = (space: string) =>
      member
        .rpc("resource_posts", {
          w: space,
          query_text: "",
          collection: "recent",
          before_id: null,
        })
        .throwOnError();
    await owner
      .rpc(
        "post_message",
        send(
          secret.data,
          "https://drive.google.com/drive/folders/private-only",
        ),
      )
      .throwOnError();
    const source = await owner
      .rpc(
        "post_message",
        send(
          general,
          "Briefing https://docs.google.com/document/d/round-notes/edit",
        ),
      )
      .throwOnError();
    expect((await library(w)).data.map((r: { id: number }) => r.id)).toEqual([
      source.data,
    ]);
    expect((await library(x)).data).toEqual([]);
    const vault = grantStore(admin, randomBytes(32));
    const tokens = {
      accessToken: randomUUID(),
      refreshToken: randomUUID(),
      expiresAt: Date.now() + 120000,
      scopes: [fileScope],
    };
    const config = {
      clientId: "synthetic",
      clientSecret: randomUUID(),
      key: randomBytes(32),
      origin: url,
    };
    let rounds = 0,
      challenge = "";
    const provider = driveConsent(admin, config, async (endpoint, init) => {
      rounds++;
      const form = init!.body as URLSearchParams;
      if (String(endpoint).endsWith("/revoke")) {
        expect(form.get("token") === tokens.refreshToken).toBe(true);
        return new Response("", { status: 200 });
      }
      if (form.get("grant_type") === "authorization_code") {
        expect(
          createHash("sha256")
            .update(form.get("code_verifier")!)
            .digest("base64url") === challenge,
        ).toBe(true);
        return Response.json({
          scope: fileScope,
          token_type: "Bearer",
          refresh_token: tokens.refreshToken,
          access_token: randomUUID(),
          expires_in: 10,
        });
      }
      expect(form.get("refresh_token") === tokens.refreshToken).toBe(true);
      return Response.json({
        token_type: "Bearer",
        access_token: randomUUID(),
        expires_in: 3600,
      });
    });
    const authorization = new URL(await provider.start(b.id, w));
    const nonce = authorization.searchParams.get("state")!;
    challenge = authorization.searchParams.get("code_challenge")!;
    expect(authorization.searchParams.get("scope")).toBe(fileScope);
    expect(authorization.searchParams.get("code_challenge_method")).toBe(
      "S256",
    );
    expect(authorization.searchParams.get("redirect_uri")).toBe(
      url + "/drive-return",
    );
    await expect(provider.finish(a.id, w, nonce, "fake")).rejects.toThrow();
    await expect(
      provider.finish(b.id, w, "x".repeat(43), "fake"),
    ).rejects.toThrow();
    expect(rounds).toBe(0);
    await provider.finish(b.id, w, nonce, "fake");
    await expect(provider.finish(b.id, w, nonce, "fake")).rejects.toThrow();
    const renewed = await provider.resolve(b.id, w);
    expect(!!renewed && renewed.expiresAt > Date.now() + 120000).toBe(true);
    expect(rounds).toBe(2);
    expect(await provider.disconnect(b.id, w)).toBe("disconnected");
    expect(await provider.resolve(b.id, w)).toBeNull();
    expect(rounds).toBe(3);
    expect(
      (
        await member.rpc("drive_challenge", {
          w,
          account: b.id,
          fingerprint: "a".repeat(64),
          consume: false,
        })
      ).error,
    ).toBeTruthy();
    const original = await vault.save(b.id, w, tokens);
    const binding = { user: b.id, workspace: w, connection: original };
    for (const client of [owner, member, pub()]) {
      expect(
        (await client.rpc("read_drive_grant", { w, account: b.id })).error,
      ).toBeTruthy();
      expect(
        (
          await client.rpc("remove_drive_grant", {
            w,
            account: b.id,
            connection: original,
          })
        ).error,
      ).toBeTruthy();
      expect(
        (
          await client.rpc("write_drive_grant", {
            w,
            account: b.id,
            connection: original,
            sealed: "invalid",
            previous: null,
          })
        ).error,
      ).toBeTruthy();
    }
    expect(await vault.resolve(b.id, x)).toBeNull();
    let calls = 0;
    const checkDrive = () =>
      viewerMetadata(
        member,
        { workspace: w, message: source.data, file: "round-notes" },
        vault.resolve,
        async () => {
          calls++;
          return Response.json({
            id: "round-notes",
            name: "Round notes",
            mimeType: "application/pdf",
            trashed: false,
          });
        },
      );
    expect((await checkDrive()).state).toBe("ready");
    expect(await vault.remove(binding)).toBe(true);
    await expect(vault.save(b.id, w, tokens, original)).rejects.toThrow();
    expect((await checkDrive()).state).toBe("connect");
    expect(calls).toBe(1);
    await vault.save(b.id, w, tokens);
    expect(await vault.remove(binding)).toBe(false);
    const find = (section: string, phrase: string) =>
      member
        .rpc("find_content", { w, section, phrase, skip_rows: 0 })
        .throwOnError();
    expect((await find("All", "hidden")).data).toEqual([]);
    expect(
      (await find("Resources", "Briefing")).data.map(
        (item: { target: string }) => item.target,
      ),
    ).toEqual([String(source.data)]);
    const traffic: string[] = [];
    mobile.on("request", (req) => {
      if (
        ["drive.google.com", "docs.google.com"].includes(
          new URL(req.url()).hostname,
        )
      )
        traffic.push("google");
    });
    await mobile
      .locator("nav")
      .getByRole("button", { name: "Resources" })
      .click();
    const hub = mobile.locator(".library");
    await expect(hub.getByText(/Document · round-notes/)).toHaveAttribute(
      "href",
      "https://docs.google.com/document/d/round-notes",
    );
    await expect(hub.getByText(/private-only/)).toHaveCount(0);
    await hub.getByLabel("Grid view").click();
    await hub.getByLabel("Save source message").click();
    await expect(hub.getByLabel("Save source message")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await hub.getByLabel("Reference collection").selectOption("saved");
    await hub.getByRole("searchbox").fill("missingexample");
    await expect(hub.getByText(/No matching Drive/)).toBeVisible();
    await hub.getByRole("searchbox").fill("Briefing");
    await expect(hub.getByText(/Document · round-notes/)).toBeVisible();
    await expect(hub.getByText("Briefing", { exact: true })).toBeVisible();
    await audit(mobile, "resource library");
    await mobile.screenshot({ path: "test-results/resources.png" });
    expect(
      await mobile.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(traffic).toEqual([]);
    await hub.getByText("View source message").click();
    await expect(
      mobile.getByRole("dialog", { name: "Linked message" }),
    ).toContainText("Briefing");
    await mobile.getByRole("dialog").getByText("Close").click();
    await hub.getByRole("searchbox").fill("");
    await hub.getByLabel("Reference collection").selectOption("recent");
    await owner
      .rpc("set_participant", { c: secret.data, person: b.id, include: true })
      .throwOnError();
    await expect(hub.getByText(/private-only/)).toBeVisible();
    await owner
      .rpc("set_participant", { c: secret.data, person: b.id, include: false })
      .throwOnError();
    await expect.poll(async () => (await library(w)).data.length).toBe(1);
    await expect(hub.getByText(/private-only/)).toHaveCount(0);
    await expect(hub.getByText("Briefing", { exact: true })).toBeVisible();
    await mobile.screenshot({ path: "test-results/discuss.png" });
    await hub.getByText("Discuss", { exact: true }).click();
    await expect(mobile.getByText("Thread · general")).toBeVisible();
    await mobile
      .getByPlaceholder("Reply in thread")
      .fill("Reviewed the briefing");
    await mobile.getByLabel("Send", { exact: true }).click();
    await expect(
      mobile.locator(".post").getByText("Reviewed the briefing"),
    ).toBeVisible();
    expect(
      (
        await owner
          .from("messages")
          .select("parent_id")
          .eq("body", "Reviewed the briefing")
          .single()
      ).data?.parent_id,
    ).toBe(source.data);
    let moved = false;
    let createdName = "";
    await desktop.route("**/api/drive", async (route) => {
      const request = route.request();
      if (request.method() === "GET")
        return route.fulfill({ json: { state: "enabled" } });
      const { action, folder, cursor, term } = request.postDataJSON();
      if (action === "status")
        return route.fulfill({ json: { state: "connected" } });
      if (action === "move") {
        const data = request.postDataJSON();
        moved =
          data.source === "club" &&
          data.file === "created" &&
          folder === "archive" &&
          data.destinationName === "Archive folder";
        return route.fulfill({ json: { state: moved ? "saved" : "denied" } });
      }
      if (action === "create" || action === "rename") {
        const data = request.postDataJSON();
        if (
          data.connection !== "fixture" ||
          folder !== "club" ||
          (action === "create"
            ? data.kind !== "spreadsheet"
            : data.file !== "created")
        )
          return route.fulfill({ status: 400 });
        createdName = data.name;
        return route.fulfill({ json: { state: "saved" } });
      }
      if (action !== "browse") return route.fulfill({ status: 400 });
      return route.fulfill({
        json: {
          state: "ready",
          connection: "fixture",
          writable: true,
          cursor: folder && !cursor && !term ? "more" : "",
          files: folder
            ? [
                ...(createdName && !cursor && (folder === "archive") === moved
                  ? [
                      {
                        id: "created",
                        name: createdName,
                        folder: false,
                        canRename: true,
                        canMove: true,
                        download: "https://docs.google.com/export",
                        pdf: true,
                      },
                    ]
                  : []),
                {
                  id: cursor ? "second" : "first",
                  name: cursor ? "Agenda" : term ? "Research" : "Schedule",
                  folder: false,
                },
              ]
            : [
                {
                  id: "archive",
                  name: "Archive folder",
                  folder: true,
                  canAdd: true,
                },
                { id: "club", name: "Club files", folder: true, canAdd: true },
              ],
        },
      });
    });
    await desktop
      .locator("nav")
      .getByRole("button", { name: "Resources" })
      .click();
    await expect(
      desktop.locator(".library").getByText(/private-only/),
    ).toBeVisible();
    const drive = desktop.getByRole("region", {
      name: "Browse personal Drive",
    });
    await drive.getByText("All authorized files").click();
    await drive.getByText("Club files").click();
    await drive.getByText("New in Drive").click();
    await drive.getByLabel("Drive item type").selectOption("spreadsheet");
    await drive.getByLabel("Drive item name").fill("Roster");
    await drive.getByRole("button", { name: "Create in Drive" }).click();
    await drive.getByLabel("Rename Roster").click();
    await drive.getByLabel("Drive item name").fill("Final roster");
    await drive.getByText("Save name").click();
    await expect(drive.getByLabel("Rename Final roster")).toBeVisible();
    await drive.getByText("More Drive files").click();
    await expect(drive.getByText(/Agenda/)).toHaveAttribute(
      "href",
      "https://drive.google.com/file/d/second/view",
    );
    await desktop.route("https://drive.google.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "Preview fixture" }),
    );
    await expect(drive.locator("iframe")).toHaveCount(0);
    await drive.getByLabel("Preview Agenda").click();
    await expect(drive.locator("iframe")).toHaveAttribute(
      "src",
      "https://drive.google.com/file/d/second/preview",
    );
    await drive.getByLabel("Close preview of Agenda").click();
    await expect(drive.locator("iframe")).toHaveCount(0);
    await desktop.unroute("https://drive.google.com/**");
    await drive.getByRole("searchbox").fill("Res");
    await drive.getByText("Search Drive").click();
    await expect(drive.getByText(/Research/)).toBeVisible();
    await drive.getByText("All authorized files").click();
    await expect(drive.getByText(/Research/)).toHaveCount(0);
    await drive.getByText("Club files").click();
    await expect(drive.getByText("Download PDF")).toHaveAttribute(
      "href",
      "https://docs.google.com/export",
    );
    await drive.getByLabel("Move Final roster").click();
    await drive.getByRole("button", { name: "All authorized files" }).click();
    await drive
      .getByRole("button", { name: "Archive folder", exact: true })
      .click();
    desktop.once("dialog", (dialog) => dialog.accept());
    await drive.getByText("Move here").click();
    await expect(drive.getByLabel("Rename Final roster")).toBeVisible();
    expect(moved).toBe(true);
    await desktop.unroute("**/api/drive");
    await desktop
      .locator(".library")
      .getByLabel("Reference collection")
      .selectOption("saved");
    await expect(desktop.getByText(/No matching Drive/)).toBeVisible();
    await desktop.locator("nav").getByText("Members", { exact: true }).click();
    await desktop.getByText("Ellis West").click();

    desktop.on("dialog", (d) => d.accept());
    for (const [label, state] of [
      ["Suspend", "suspended"],
      ["Restore access", "active"],
      ["Revoke access", "revoked"],
    ]) {
      await desktop.getByText(label, { exact: true }).click();
      await expect(desktop.locator(".details p").first()).toContainText(state);
      if (state === "active")
        await expect(mobile.locator(".shell")).toBeVisible();
      expect(!!(await vault.resolve(b.id, w))).toBe(state === "active");
      if (state !== "active") {
        expect((await library(w)).data).toEqual([]);
        await expect(mobile.getByText("Your invitations")).toBeVisible();
        await expect(mobile.locator(".shell")).toHaveCount(0);
        expect(
          (await owner.rpc("post_message", send(dm, "blocked"))).error?.code,
        ).toBe("42501");
        expect(
          (
            await member.rpc("read_thread", {
              parent: results[0].data,
              seen: reply,
            })
          ).error?.code,
        ).toBe("42501");
        expect((await member.from("thread_reads").select("root")).data).toEqual(
          [],
        );
      }
      expect((await member.from("workspaces").select("id")).data).toEqual(
        state === "active" ? [{ id: w }] : [],
      );
    }
    expect((await member.from("messages").select("id")).data).toEqual([]);
    expect(
      (await member.rpc("post_message", send(general, "revoked"))).error?.code,
    ).toBe("42501");
    await mobile.reload();
    await expect(mobile.getByText("Your invitations")).toBeVisible();
    const candidate = pub();
    await candidate.auth.signInWithPassword({ email: c.email, password });
    const application = { w, nickname: "Morgan", reason: "Join practice" };
    expect(
      (await candidate.rpc("apply_membership", application)).error?.code,
    ).toBe("42501");
    sql(
      `insert into nexus_private.clearances(workspace_id,user_id) values('${w}','${c.id}')`,
    );
    await candidate.rpc("apply_membership", application).throwOnError();
    expect(
      (
        await candidate.rpc("review_application", {
          w,
          person: c.id,
          outcome: "approve",
        })
      ).error?.code,
    ).toBe("42501");
    await desktop
      .getByRole("button", { name: "Administration", exact: true })
      .click();
    await desktop.getByText("Approve", { exact: true }).click();
    await expect
      .poll(
        async () =>
          (await candidate.from("workspaces").select("id")).data?.length,
      )
      .toBe(2);
    expect(
      (await candidate.from("messages").select("id").eq("conversation_id", dm))
        .data,
    ).toEqual([]);
    const group = (await candidate.rpc("direct", { w, people: [a.id] })).data;
    expect(group).toBeTruthy();
    expect(group).not.toBe(dm);
    sql(
      `insert into memberships(workspace_id,user_id,display_name,status,adult_verified_at) values ('${x}','${b.id}','Test adult','active',now())`,
    );
    const trio = await owner
      .rpc("direct", { w: x, people: [b.id, c.id] })
      .throwOnError();
    expect(
      (await member.rpc("direct", { w: x, people: [c.id, a.id] })).data,
    ).toBe(trio.data);
    await candidate
      .rpc("post_message", { ...send(trio.data, "Three participants"), w: x })
      .throwOnError();
    expect(
      (
        await member
          .from("messages")
          .select("body")
          .eq("conversation_id", trio.data)
      ).data,
    ).toEqual([{ body: "Three participants" }]);
    sql(
      `update memberships set status='suspended' where workspace_id='${x}' and user_id='${b.id}'`,
    );
    expect(
      (
        await candidate.rpc("post_message", {
          ...send(trio.data, "Rejected"),
          w: x,
        })
      ).error?.code,
    ).toBe("42501");
    await mobile.getByText("Sign out").click();
    await mobile.getByText("Forgot password?").click();
    await mobile.getByLabel("Email address").fill(b.email);
    await mobile.getByText("Send recovery link").click();
    await expect(mobile.getByRole("status")).toContainText("Mailpit");
    async function redeem(page: typeof mobile, address: string) {
      const mail = "http://127.0.0.1:54324/api/v1/";
      const response = await fetch(
        mail + "search?query=" + encodeURIComponent("to:" + address),
      );
      const { messages } = await response.json();
      const message = await (
        await fetch(mail + "message/" + messages[0].ID)
      ).json();
      const link = message.HTML.match(
        /href="([^"]*verify[^"]*)"/,
      )?.[1].replaceAll("&amp;", "&");
      if (!link || new URL(link).origin !== status.API_URL)
        throw Error("Missing local recovery link");
      await page.goto(link).catch(() => {
        throw Error("Recovery redirect failed");
      });
    }
    await redeem(mobile, b.email);
    await mobile
      .getByLabel("Password", { exact: true })
      .fill(password + "Changed", { timeout: 8000 });
    await mobile.getByText("Update password").click();
    await expect(mobile.getByRole("status")).toContainText("Password updated");
    expect(
      (
        await pub().auth.signInWithPassword({
          email: b.email,
          password: password + "Changed",
        })
      ).error,
    ).toBeNull();
    execFileSync("node", ["scripts/provision-local.mjs", w, setupAddress], {
      stdio: "pipe",
    });
    setupId = execFileSync(
      "docker",
      ["exec", "-i", "supabase_db_Nexus", "psql", "-U", "postgres", "-At"],
      { input: `select id from auth.users where email='${setupAddress}'` },
    )
      .toString()
      .trim();
    const fresh = await browser.newContext({
      viewport: { width: 320, height: 700 },
      colorScheme: "light",
    });
    try {
      const first = await fresh.newPage();
      await first.goto(url);
      await first.getByText("First sign-in").click();
      await expect(first.getByLabel("Email address")).toHaveValue(
        "preview-owner@example.test",
      );
      await first.getByLabel("Email address").fill("outside@example.org");
      await first.getByText("Send setup link").click();
      await expect(first.getByRole("status")).toContainText(
        "Local email stays in Mailpit",
      );
      await first.getByLabel("Email address").fill(setupAddress);
      await first.getByText("Send setup link").click();
      await expect(first.getByRole("status")).toContainText("Mailpit");
      await expect(
        first.getByRole("link", { name: "Open Mailpit" }),
      ).toHaveAttribute("href", "http://127.0.0.1:54324/");
      await audit(first, "local mailbox");
      await first.screenshot({ path: "test-results/mailbox.png" });
      await redeem(first, setupAddress);
      await first
        .getByLabel("Password", { exact: true })
        .fill(password + "New");
      await first.getByText("Update password").click();
      await expect(first.getByText("Apply to Coastal Debate")).toBeVisible();
      await expect(first.locator(".shell")).toHaveCount(0);
      await first.getByLabel("Preferred name").fill("Avery");
      await first
        .getByLabel("Why would you like to join?")
        .fill("Adult test account");
      await first.getByText("Submit application").click();
      await expect(first.getByText(/Awaiting review/)).toBeVisible();
      await audit(first, "applicant");
      expect(
        await first.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    } finally {
      await fresh.close();
    }
  } finally {
    await desktopContext.close();
    await mobileContext.close();
    sql(`begin; delete from reactions where message_id in (select id from messages where workspace_id in ('${w}','${x}')); delete from message_marks where message_id in (select id from messages where workspace_id in ('${w}','${x}')); ${["read_states", "messages", "participants", "conversations", "settings_audit", "membership_audit", "invitations", "nexus_private.clearances", "assignments", "roles", "memberships"].map((t) => "delete from " + t + " where workspace_id in ('" + w + "','" + x + "');").join(" ")}
 delete from workspaces where id in ('${w}','${x}');commit;`);
    if (setupId) await admin.auth.admin.deleteUser(setupId);
    for (const u of [a, b, c]) await admin.auth.admin.deleteUser(u.id);
  }
});
