import { calendarResponse } from "../app/server/calendar";
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import AxeBuilder from "@axe-core/playwright";
test("workspace productivity", async ({ browser }) => {
  test.setTimeout(100000);
  const config = JSON.parse(
    execFileSync("supabase", ["status", "-o", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
  if (
    config.API_URL !== "http://127.0.0.1:54321" ||
    config.linked_project_ref !== "nfghvsuawjftwgnhngox"
  )
    throw Error("Local Nexus only");
  const admin = createClient(config.API_URL, config.SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const w = randomUUID(),
    room = randomUUID(),
    hidden = randomUUID(),
    password = randomUUID() + "aB7!";
  const ids: string[] = [];
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    timezoneId: "America/New_York",
  });
  const small = await browser.newContext({
    viewport: { width: 360, height: 790 },
    timezoneId: "America/Chicago",
    colorScheme: "dark",
  });
  async function user() {
    const email = randomUUID() + "@example.test";
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error || !data.user) throw Error("Failed local test setup");
    ids.push(data.user.id);
    return { email, id: data.user.id };
  }
  function sql(input: string) {
    execFileSync(
      "docker",
      [
        "exec",
        "-i",
        "supabase_db_Nexus",
        "psql",
        "-X",
        "-U",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      { input, stdio: ["pipe", "ignore", "pipe"] },
    );
  }
  try {
    const a = await user(),
      b = await user();
    sql(`begin;
 insert into workspaces(id,name) values ('${w}','Test chapter');
 insert into memberships(workspace_id,user_id,display_name,status,adult_verified_at)
 values ('${w}','${a.id}','Reed Vale','active',now()),('${w}','${b.id}','Jamie North','active',now());
 insert into assignments select workspace_id,'${a.id}',id from roles where workspace_id='${w}' and kind='owner';
 insert into assignments select workspace_id,'${b.id}',id from roles where workspace_id='${w}' and kind='guest';
 insert into conversations(id,workspace_id,name,private,creator) values ('${room}','${w}','planning',false,'${a.id}'),('${hidden}','${w}','private team',true,'${a.id}');
 insert into participants values ('${w}','${hidden}','${a.id}');
 insert into channel_items(workspace_id,conversation_id,author,kind,title) values ('${w}','${hidden}','${a.id}','Tasks','Confidential roster');
 commit;`);
    const desk = await context.newPage(),
      mobile = await small.newPage();
    for (const [page, actor] of [
      [desk, a],
      [mobile, b],
    ] as const) {
      await page.goto("http://127.0.0.1:3000");
      await page.getByLabel("Email address").fill(actor.email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(
        page.getByRole("heading", {
          name: "Welcome, " + (actor === a ? "Reed Vale" : "Jamie North"),
        }),
      ).toBeVisible();
      await expect(page.getByText("No announcements yet.")).toBeVisible();
      await expect(
        page
          .locator(".overview")
          .getByText("Confidential roster", { exact: false }),
      ).toHaveCount(actor === a ? 1 : 0);
      await page.screenshot({
        path: "test-results/home-" + (actor === a ? "desk" : "mobile") + ".png",
      });
      const checks = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(checks.violations.map((v) => v.id)).toEqual([]);
      await page.locator("nav").getByText("Tasks", { exact: true }).click();
    }
    await expect(desk.getByText("Confidential roster")).toBeVisible();
    await desk.getByText("New task", { exact: true }).click();
    await desk
      .getByRole("combobox", { name: "Conversation", exact: true })
      .selectOption(room);
    await desk.getByLabel("Task title").fill("Prepare schedule");
    await desk.getByText("Assign members").click();
    await desk.getByLabel("Jamie North").check();
    await desk.getByLabel("Due date (optional)").fill("2027-06-15T10:00");
    await desk.getByText("Add checklist and labels").click();
    await desk
      .getByLabel("Checklist, one step per line")
      .fill("Confirm rooms\nFind volunteers");
    await desk
      .getByLabel("Labels, separated by commas")
      .fill("Logistics, February");
    await desk.getByText("Add task", { exact: true }).click();
    await expect(
      mobile.getByText("Prepare schedule", { exact: true }),
    ).toBeVisible();
    await expect(mobile.getByText("Confidential roster")).toHaveCount(0);
    await expect(mobile.locator(".work-item")).toContainText("9:00");
    await mobile.getByText("Checklist · 0 of 2").click();
    await mobile.getByLabel("Confirm rooms").click();
    await expect(mobile.getByLabel("Confirm rooms")).toBeChecked();
    await expect(desk.getByText("Checklist · 1 of 2")).toBeVisible();
    await expect(mobile.getByText("Logistics · February")).toBeVisible();
    await mobile.getByText("Edit checklist and labels").click();
    await mobile
      .locator(".work-item")
      .getByLabel("Checklist, one step per line")
      .fill("Find volunteers\nConfirm rooms\nReport count");
    await mobile.getByText("Save checklist").click();
    await expect(desk.getByText("Checklist · 1 of 3")).toBeVisible();
    await expect(mobile.getByLabel("Confirm rooms")).toBeChecked();
    await mobile.getByText("Checklist · 1 of 3").click();
    await mobile.getByLabel("Task layout").selectOption("Board");
    await mobile
      .getByLabel("Status for Prepare schedule")
      .selectOption("In progress");
    await expect(desk.getByLabel("Status for Prepare schedule")).toHaveValue(
      "In progress",
    );
    await desk.getByLabel("Task layout").selectOption("Board");
    await desk
      .locator(".work-item")
      .filter({ hasText: "Prepare schedule" })
      .dragTo(
        desk.locator(".task-grid section").filter({
          has: desk.getByRole("heading", { name: "Done", exact: true }),
        }),
      );
    await expect(
      mobile.getByLabel("Prepare schedule", { exact: true }),
    ).toBeChecked();
    for (const [page, label] of [
      [desk, "desk"],
      [mobile, "mobile"],
    ] as const) {
      await page.screenshot({ path: "test-results/board-" + label + ".png" });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(
        result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
      ).toEqual([]);
    }
    await mobile.getByText("New task", { exact: true }).click();
    await mobile
      .getByRole("combobox", { name: "Conversation", exact: true })
      .selectOption("personal");
    await mobile.getByLabel("Task title").fill("Private reminder");
    await mobile.getByText("Add task", { exact: true }).click();
    await expect(
      mobile.getByLabel("Private reminder", { exact: true }),
    ).toBeVisible();
    await desk.reload();
    await desk.locator("nav").getByText("Tasks", { exact: true }).click();
    await expect(
      desk.getByLabel("Prepare schedule", { exact: true }),
    ).toBeVisible();
    await expect(desk.getByText("Private reminder")).toHaveCount(0);
    await desk.getByLabel("Task layout").selectOption("Calendar");
    await desk.getByLabel("Go to date").fill("2027-06-15");
    await expect(
      desk.getByLabel("Prepare schedule", { exact: true }),
    ).toBeVisible();
    await mobile.locator("nav").getByText("More", { exact: true }).click();
    for (const page of [desk, mobile]) {
      await page.locator("nav").getByText("Calendar", { exact: true }).click();
      await page.getByLabel("Go to date").fill("2027-06-15");
    }
    await desk.getByText("New event", { exact: true }).click();
    await desk
      .getByRole("combobox", { name: "Conversation", exact: true })
      .selectOption(room);
    await desk.getByLabel("Event title").fill("Shared practice");
    await desk.getByLabel("Starts at").fill("2027-06-15T10:00");
    await desk.getByLabel("Sign-up limit (optional)").fill("1");
    await desk.getByText("Add event", { exact: true }).click();
    await expect(mobile.locator(".work-item")).toContainText("9:00");
    await mobile.getByLabel("RSVP for Shared practice").selectOption("Going");
    await expect(desk.getByText(/0 of 1 spots left/)).toBeVisible();
    await expect(
      desk
        .getByLabel("RSVP for Shared practice")
        .locator('option:has-text("Going")'),
    ).toHaveJSProperty("disabled", true);
    await desk.getByText("Responses (1)").click();
    await expect(desk.getByText("Jamie North · Going")).toBeVisible();
    await mobile.getByLabel("RSVP for Shared practice").selectOption("Maybe");
    await expect(desk.getByText("Jamie North · Maybe")).toBeVisible();
    await expect(desk.getByText(/1 of 1 spots left/)).toBeVisible();
    await desk.getByText("Attendance", { exact: true }).click();
    await desk.getByLabel("Attendance for Jamie North").selectOption("Present");
    await expect(desk.getByLabel("Attendance for Jamie North")).toHaveValue(
      "Present",
    );
    await desk.getByLabel("Attendance for Reed Vale").selectOption("Late");
    await expect(desk.getByLabel("Attendance for Reed Vale")).toHaveValue(
      "Late",
    );
    await mobile.getByText("My attendance").click();
    await expect(mobile.getByText(/Present ·/)).toBeVisible();
    await mobile.screenshot({ path: "test-results/calendar.png" });
    for (const span of ["Week", "Day", "Agenda"]) {
      await mobile.getByLabel("Calendar view").selectOption(span);
      await expect(mobile.getByLabel("RSVP for Shared practice")).toHaveValue(
        "Maybe",
      );
    }
    await mobile.getByLabel("Next period").click();
    await expect(mobile.getByText("No matching events.")).toBeVisible();
    await mobile.getByLabel("Previous period").click();
    await expect(mobile.getByLabel("RSVP for Shared practice")).toHaveValue(
      "Maybe",
    );
    const audit = await new AxeBuilder({ page: mobile })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      audit.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    ).toEqual([]);
    await mobile.locator("nav").getByText("Home", { exact: true }).click();
    await expect(
      mobile
        .locator(".overview")
        .getByText("Private reminder", { exact: false }),
    ).toBeVisible();
    await mobile.locator("nav").getByText("More", { exact: true }).click();
    await mobile.locator("nav").getByText("Search and saved").click();
    await mobile.getByLabel("Search category").selectOption("All");
    await mobile.getByLabel("Search this workspace").fill("Confidential");
    await expect(mobile.getByText("No matching results.")).toBeVisible();
    await mobile.getByLabel("Search this workspace").fill("schedule");
    await mobile
      .locator(".results")
      .getByText(/Prepare schedule/)
      .click();
    await expect(
      mobile.getByLabel("Prepare schedule", { exact: true }),
    ).toBeChecked();
    await expect(
      mobile.getByLabel("Private reminder", { exact: true }),
    ).toHaveCount(0);
    await mobile.getByText("Show all tasks").click();
    await expect(
      mobile.getByLabel("Private reminder", { exact: true }),
    ).toBeVisible();
    await desk.keyboard.press("Control+k");
    await desk
      .getByLabel("Find a member, workspace or page")
      .fill("Shared practice");
    await desk.keyboard.press("Enter");
    await desk
      .locator(".results")
      .getByText(/Shared practice/)
      .click();
    await expect(desk.getByLabel("RSVP for Shared practice")).toBeVisible();
    const actorClient = async (email: string) => {
      const api = createClient(
        config.API_URL,
        config.PUBLISHABLE_KEY || config.ANON_KEY,
        { auth: { persistSession: false, autoRefreshToken: false } },
      );
      expect(
        (await api.auth.signInWithPassword({ email, password })).error,
      ).toBeNull();
      return api;
    };
    const owner = await actorClient(a.email),
      guest = await actorClient(b.email);
    const records = await guest
      .from("attendance")
      .select("person,outcome,event_id")
      .eq("workspace_id", w);
    expect(records.data).toHaveLength(1);
    expect(records.data![0]).toMatchObject({
      person: b.id,
      outcome: "Present",
    });
    expect(
      (
        await guest.rpc("record_attendance", {
          e: records.data![0].event_id,
          member_id: b.id,
          mark: "Excused",
        })
      ).error,
    ).toBeTruthy();
    expect(
      (await owner.from("attendance").select("person").eq("workspace_id", w))
        .data,
    ).toHaveLength(2);
    const event_id = records.data![0].event_id;
    const competition = await Promise.all([
      owner
        .from("event_responses")
        .insert({ event_id, workspace_id: w, person: a.id, response: "Going" }),
      guest
        .from("event_responses")
        .update({ response: "Going" })
        .eq("event_id", event_id)
        .eq("person", b.id),
    ]);
    expect(competition.filter((r) => !r.error)).toHaveLength(1);
    expect(
      (
        await owner
          .from("event_responses")
          .select("person")
          .eq("event_id", event_id)
          .eq("response", "Going")
      ).data,
    ).toHaveLength(1);
    const sample = {
      w,
      c: hidden,
      subject: "Select your slots",
      options: ["Monday", "Tuesday"],
      hidden: false,
      multi: true,
      deadline: new Date(Date.now() + 86400000).toISOString(),
    };
    const secret = await owner.rpc("make_poll", sample);
    expect(secret.error).toBeNull();
    expect(
      (await guest.rpc("poll_status", { pid: secret.data })).error,
    ).toBeTruthy();
    expect(
      (await guest.rpc("cast_vote", { pid: secret.data, answers: [1] })).error,
    ).toBeTruthy();
    expect(
      (await guest.from("polls").select("id").eq("id", secret.data)).data,
    ).toEqual([]);
    expect(
      (await owner.rpc("cast_vote", { pid: secret.data, answers: [1, 1] }))
        .error,
    ).toBeTruthy();
    expect(
      (await owner.rpc("cast_vote", { pid: secret.data, answers: [1, 2] }))
        .error,
    ).toBeNull();
    expect(
      (await owner.rpc("poll_status", { pid: secret.data })).data.named,
    ).toEqual([{ person: a.id, answers: [1, 2] }]);
    await desk.locator("nav").getByText("Polls", { exact: true }).click();
    await desk.getByText("New poll").click();
    await desk
      .getByRole("combobox", { name: "Audience", exact: true })
      .selectOption(room);
    await desk.getByLabel("Question").fill("Which practice venue?");
    await desk.getByLabel("Choices, one per line").fill("Library\nAuditorium");
    await desk.getByLabel("Close voting at").fill(sample.deadline.slice(0, 16));
    await desk.getByText("Publish poll").click();
    await expect(desk.getByText("Close poll", { exact: true })).toBeVisible();
    await mobile.locator("nav").getByText("More", { exact: true }).click();
    await mobile.locator("nav").getByText("Polls", { exact: true }).click();
    await mobile.getByText("Which practice venue?").click();
    await mobile.getByLabel("Library").check();
    await mobile.getByText("Submit vote").click();
    await expect(mobile.getByText("Vote recorded.")).toBeVisible();
    const pid = (
      await guest.from("polls").select("id").eq("workspace_id", w).single()
    ).data!.id;
    expect(
      (await guest.rpc("cast_vote", { pid, answers: [2] })).error,
    ).toBeTruthy();
    expect((await guest.rpc("close_poll", { pid })).error).toBeTruthy();
    expect((await guest.rpc("poll_status", { pid })).data.totals).toBeNull();
    sql(
      "do $$ begin if not exists(select from nexus_private.poll_receipts where poll_id='" +
        pid +
        "' and named_choices is null) then raise exception 'Unexpected receipt';end if;end $$;",
    );
    desk.once("dialog", (d) => d.accept());
    await desk.getByText("Close poll", { exact: true }).click();
    await expect(desk.getByText("Voting closed.")).toBeVisible();
    await mobile.getByText("Refresh results").click();
    await expect(mobile.getByText("Library · 1")).toBeVisible();
    expect(
      (await owner.rpc("cast_vote", { pid, answers: [2] })).error,
    ).toBeTruthy();
    expect((await guest.rpc("poll_status", { pid })).data.named).toBeNull();
    await mobile.screenshot({ path: "test-results/poll.png" });
    await desk.locator("nav").getByText("Forms", { exact: true }).click();
    await desk.getByText("New form").click();
    await desk
      .getByRole("combobox", { name: "Audience", exact: true })
      .selectOption(room);
    await desk.getByLabel("Purpose").selectOption("Sign-up");
    await desk.getByLabel("Form title").fill("Practice judges");
    await desk
      .getByLabel("Questions, one per line")
      .fill("Preferred event?\nAvailable hours?");
    await desk.getByLabel("Response limit").fill("1");
    await desk.getByLabel("Close form at").fill(sample.deadline.slice(0, 16));
    await desk.getByText("Publish form").click();
    await expect(desk.getByText("No responses yet.")).toBeVisible();
    await mobile.locator("nav").getByText("More", { exact: true }).click();
    await mobile.locator("nav").getByText("Forms", { exact: true }).click();
    await mobile.getByText("Practice judges").click();
    await mobile.getByLabel("Preferred event?").fill("Impromptu");
    await mobile.getByLabel("Available hours?").fill("Morning only");
    await mobile.getByText("Submit response").click();
    await expect(mobile.getByText("Response recorded.")).toBeVisible();
    await desk.getByText("Refresh responses").click();
    await desk.locator("summary").filter({ hasText: "Jamie North" }).click();
    await expect(desk.getByText("Morning only")).toBeVisible();
    const fid = (
      await owner
        .from("channel_forms")
        .select("id")
        .eq("workspace_id", w)
        .single()
    ).data!.id;
    expect(
      (
        await owner.rpc("submit_channel_form", {
          fid,
          entries: ["Late", "Entry"],
        })
      ).error,
    ).toBeTruthy();
    expect((await guest.rpc("close_channel_form", { fid })).error).toBeTruthy();
    const formArgs = {
      w,
      c: room,
      subject: "Availability",
      purpose: "Feedback",
      prompts: ["When?"],
      slots: 2,
      deadline: sample.deadline,
    };
    const second = (await owner.rpc("create_channel_form", formArgs)).data;
    expect(
      (
        await owner.rpc("submit_channel_form", {
          fid: second,
          entries: ["Friday"],
        })
      ).error,
    ).toBeNull();
    expect(
      (await guest.from("form_answers").select("*").eq("form_id", second)).data,
    ).toEqual([]);
    expect(
      (
        await owner.rpc("submit_channel_form", {
          fid: second,
          entries: ["again"],
        })
      ).error,
    ).toBeTruthy();
    expect(
      (await owner.rpc("close_channel_form", { fid: second })).error,
    ).toBeNull();
    expect(
      (
        await guest.rpc("submit_channel_form", {
          fid: second,
          entries: ["Late"],
        })
      ).error,
    ).toBeTruthy();
    const race = (
      await owner.rpc("create_channel_form", { ...formArgs, slots: 1 })
    ).data;
    const attempts = await Promise.all(
      [owner, guest].map((api) =>
        api.rpc("submit_channel_form", { fid: race, entries: ["Sunday"] }),
      ),
    );
    expect(attempts.filter((a) => !a.error)).toHaveLength(1);
    expect(
      (await new AxeBuilder({ page: mobile }).analyze()).violations.map(
        (v) => v.id,
      ),
    ).toEqual([]);
    sql("update conversations set announcements=true where id='" + room + "';");
    await owner
      .rpc("post_message", {
        w,
        c: room,
        token: randomUUID(),
        content: "Tournament briefing",
      })
      .throwOnError();
    const post_id = (
      await owner
        .from("messages")
        .select("id")
        .eq("conversation_id", room)
        .single()
    ).data!.id;
    const ack = { post_id, expected: 1, accept: true };
    await mobile.locator("nav").getByText("Messages", { exact: true }).click();
    await mobile.getByText("planning", { exact: false }).first().click();
    await mobile.getByText("Announcement acknowledgments").click();
    await mobile.getByText("Acknowledge announcement", { exact: true }).click();
    await expect(mobile.getByText(/Acknowledged on/)).toBeVisible();
    expect((await guest.rpc("announcement_receipts", ack)).data).toHaveLength(
      1,
    );
    expect(
      (await owner.rpc("announcement_receipts", { ...ack, accept: false }))
        .data[0].person,
    ).toBe(b.id);
    expect(
      (
        await owner.rpc("revise", {
          mid: post_id,
          expected: 1,
          replacement: "Updated briefing",
        })
      ).error,
    ).toBeNull();
    expect((await guest.rpc("announcement_receipts", ack)).error).toBeTruthy();
    expect(
      (
        await owner.rpc("announcement_receipts", {
          ...ack,
          expected: 2,
          accept: false,
        })
      ).data,
    ).toEqual([]);
    const notifications = async () => {
      const result = await guest.rpc("notification_feed", { w });
      expect(result.error).toBeNull();
      return result.data.items as {
        category: string;
        fresh: boolean;
        target: string;
      }[];
    };
    const feed = await notifications();
    expect(feed.some((i) => i.category === "Announcement" && i.fresh)).toBe(
      true,
    );
    expect(JSON.stringify(feed)).not.toContain("briefing");
    expect(feed.some((i) => i.target === hidden)).toBe(false);
    await mobile.locator("nav").getByText("More", { exact: true }).click();
    await mobile
      .locator("nav")
      .getByRole("button", { name: "Notifications", exact: true })
      .click();
    await expect(mobile.getByText(/New · Announcement/)).toBeVisible();
    await mobile.getByLabel("Daily digest").check();
    await mobile
      .locator(".inbox summary")
      .filter({ hasText: /updates/ })
      .first()
      .click();
    await expect(mobile.getByText(/Announcement \(1\)/)).toBeVisible();
    await mobile.getByLabel("Daily digest").uncheck();
    await mobile.getByText("Mark all seen").click();
    await expect(mobile.getByText("Mark all seen")).toBeDisabled();
    await mobile.getByText("Snooze for an hour").click();
    await expect(mobile.getByText("End snooze")).toBeVisible();
    await mobile.getByText("Notification preferences").click();
    await mobile.getByLabel("Announcement", { exact: true }).uncheck();
    await mobile.getByText("Save preferences").click();
    await expect(
      mobile.locator(".inbox .item").filter({ hasText: "Announcement" }),
    ).toHaveCount(0);
    expect(
      (await notifications()).some((i) => i.category === "Announcement"),
    ).toBe(false);
    expect(
      (await owner.from("inbox_preferences").select("*").eq("workspace_id", w))
        .data,
    ).toEqual([]);
    await guest
      .from("inbox_preferences")
      .update({ categories: ["Announcement"] })
      .eq("workspace_id", w)
      .throwOnError();
    expect((await notifications())[0].fresh).toBe(false);
    await guest
      .from("room_preferences")
      .upsert({
        workspace_id: w,
        user_id: b.id,
        conversation_id: room,
        muted: true,
        favorite: false,
      })
      .throwOnError();
    expect(await notifications()).toEqual([]);
    await desk.locator("nav").getByText("Calendar", { exact: true }).click();
    await desk.getByLabel("Go to date").fill("2027-03-07");
    await desk.getByText("New event", { exact: true }).click();
    await desk
      .getByRole("combobox", { name: "Conversation", exact: true })
      .selectOption("personal");
    await desk.getByLabel("Event title").fill("Practice series");
    await desk.getByLabel("Starts at").fill("2027-03-07T10:00");
    await desk
      .getByRole("combobox", { name: "Repeat", exact: true })
      .selectOption("Weekly");
    await desk.getByLabel("Total occurrences").fill("3");
    await desk.getByText("Add event", { exact: true }).click();
    await expect(
      desk.getByText("Practice series", { exact: true }),
    ).toHaveCount(3);
    const sessions = (
      await owner
        .from("channel_items")
        .select("at_time")
        .eq("workspace_id", w)
        .eq("title", "Practice series")
        .order("at_time")
    ).data!;
    expect(sessions.map((s) => new Date(s.at_time).getUTCHours())).toEqual([
      15, 14, 14,
    ]);
    expect(
      (
        await guest
          .from("channel_items")
          .select("at_time")
          .eq("workspace_id", w)
          .eq("title", "Practice series")
      ).data,
    ).toEqual([]);
    sql(
      "update conversations set announcements=false where id='" + room + "';",
    );
    await desk.locator("nav").getByText("Tasks", { exact: true }).click();
    const card = desk
      .locator(".work-item")
      .filter({ hasText: "Prepare schedule" });
    await card.getByText("Start discussion").click();
    await card.getByLabel("First comment").fill("Can we meet on Saturday?");
    await card.getByText("Post to conversation").click();
    await expect(
      desk.locator(".post").getByText(/Can we meet on Saturday/),
    ).toBeVisible();
    await desk.locator(".post").getByLabel("Message actions").click();
    const dialog = desk.getByRole("dialog", { name: "Share message" });
    await dialog.getByText("Create task or event").click();
    await dialog.getByLabel("Linked item title").fill("Reserve the room");
    await dialog.getByText("Create linked item").click();
    await expect(dialog.getByText(/Added to Tasks/)).toBeVisible();
    await dialog.getByText("Close", { exact: true }).click();
    await mobile.locator("nav").getByText("Tasks", { exact: true }).click();
    await mobile
      .locator(".work-item")
      .filter({ hasText: "Reserve the room" })
      .getByText("View discussion")
      .click();
    await expect(
      mobile.locator(".post").getByText(/Can we meet on Saturday/),
    ).toBeVisible();
    const linked = (
      await guest
        .from("channel_items")
        .select("id,discussion_id")
        .eq("workspace_id", w)
        .eq("title", "Reserve the room")
        .single()
    ).data!;
    expect(
      (
        await owner.from("channel_items").insert({
          workspace_id: w,
          author: a.id,
          conversation_id: hidden,
          title: "Cross channel",
          kind: "Tasks",
          discussion_id: linked.discussion_id,
        })
      ).error,
    ).toBeTruthy();
    expect(
      (
        await guest.rpc("start_item_discussion", {
          item_id: linked.id,
          initial_comment: "Duplicate",
        })
      ).error,
    ).toBeTruthy();
    const privateId = (
      await owner
        .from("channel_items")
        .select("id")
        .eq("workspace_id", w)
        .eq("title", "Practice series")
        .limit(1)
        .single()
    ).data!.id;
    expect(
      (
        await owner.rpc("start_item_discussion", {
          item_id: privateId,
          initial_comment: "Keep private",
        })
      ).error,
    ).toBeTruthy();
    const first = (
      await owner
        .from("channel_items")
        .select("id")
        .eq("workspace_id", w)
        .eq("title", "Prepare schedule")
        .single()
    ).data!.id;
    await owner
      .from("channel_items")
      .update({ stage: "Open" })
      .eq("id", first)
      .throwOnError();
    await desk.locator("nav").getByText("Tasks", { exact: true }).click();
    const related = desk
      .locator(".work-item")
      .filter({ hasText: "Reserve the room" });
    await related.getByText("Prerequisites (0)").click();
    await related.getByLabel("Require Prepare schedule").click();
    await expect(related.getByText("Prerequisites (1)")).toBeVisible();
    expect(
      (
        await owner
          .from("channel_items")
          .update({ prerequisites: [linked.id] })
          .eq("id", first)
      ).error,
    ).toBeTruthy();
    const confidential = (
      await owner
        .from("channel_items")
        .select("id")
        .eq("conversation_id", hidden)
        .single()
    ).data!.id;
    expect(
      (
        await owner
          .from("channel_items")
          .update({ prerequisites: [confidential] })
          .eq("id", linked.id)
      ).error,
    ).toBeTruthy();
    await related
      .getByLabel("Status for Reserve the room")
      .selectOption("Done");
    await expect(desk.getByText(/Finish the prerequisites/)).toBeVisible();
    await guest
      .from("channel_items")
      .update({ stage: "Done" })
      .eq("id", first)
      .throwOnError();
    await expect(related.getByText("Prepare schedule · Done")).toBeVisible();
    await related
      .getByLabel("Status for Reserve the room")
      .selectOption("Done");
    await expect(
      related.getByLabel("Reserve the room", { exact: true }),
    ).toBeChecked();
    await desk.locator("nav").getByText("Calendar", { exact: true }).click();
    await desk.getByText("Calendar export", { exact: true }).click();
    const fileEvent = desk.waitForEvent("download");
    await desk.getByText("Download ICS").click();
    const download = await fileEvent;
    expect(download.suggestedFilename()).toBe("nexus.ics");
    const content = await readFile(await download.path(), "utf8");
    expect(content.match(/SUMMARY:Practice series/g)).toHaveLength(3);
    expect(content).not.toContain("Shared practice");
    const fingerprint = () =>
      createHash("sha256").update(randomUUID()).digest("hex");
    // Use a rolling window for feed tests independently of the fixed DST fixtures above.
    sql(
      "update channel_items set at_time=now()+interval '2 days' where workspace_id='" +
        w +
        "' and kind='Events';",
    );
    const syntheticToken = fingerprint();
    const hash_value = createHash("sha256")
      .update(syntheticToken)
      .digest("hex");
    const configure = { w, c: null, operation: "replace", hash_value };
    expect((await owner.rpc("configure_calendar", configure)).error).toBeNull();
    expect(
      (await guest.rpc("read_calendar", { hash_value })).error,
    ).toBeTruthy();
    expect(
      (await admin.rpc("read_calendar", { hash_value })).data.map(
        (v: { title: string }) => v.title,
      ),
    ).toEqual(Array(3).fill("Practice series"));
    const serve = () =>
      calendarResponse(
        syntheticToken,
        async (hash_value) =>
          (await admin.rpc("read_calendar", { hash_value })).data,
      );
    expect(
      (await (await serve()).text()).match(/SUMMARY:Practice series/g),
    ).toHaveLength(3);
    const nextHash = fingerprint();
    expect(
      (
        await owner.rpc("configure_calendar", {
          ...configure,
          c: room,
          hash_value: nextHash,
        })
      ).error,
    ).toBeNull();
    expect((await admin.rpc("read_calendar", { hash_value })).data).toBeNull();
    expect((await serve()).status).toBe(404);
    expect(
      (await admin.rpc("read_calendar", { hash_value: nextHash })).data,
    ).toHaveLength(1);
    expect(
      (
        await guest.rpc("configure_calendar", {
          ...configure,
          c: hidden,
          hash_value: fingerprint(),
        })
      ).error,
    ).toBeTruthy();
    expect(
      (
        await owner.rpc("configure_calendar", {
          ...configure,
          operation: "revoke",
        })
      ).error,
    ).toBeNull();
    expect(
      (await admin.rpc("read_calendar", { hash_value: nextHash })).data,
    ).toBeNull();
    const privateHash = fingerprint();
    expect(
      (
        await owner.rpc("configure_calendar", {
          ...configure,
          c: hidden,
          hash_value: privateHash,
        })
      ).error,
    ).toBeNull();
    expect(
      (await admin.rpc("read_calendar", { hash_value: privateHash })).data,
    ).toEqual([]);
    sql(
      "delete from participants where conversation_id='" +
        hidden +
        "' and user_id='" +
        a.id +
        "';",
    );
    expect(
      (await admin.rpc("read_calendar", { hash_value: privateHash })).data,
    ).toBeNull();
    await desk.locator("nav").getByText("Messages", { exact: true }).click();
    await desk.getByText("New channel", { exact: true }).click();
    await desk.getByLabel("Channel name").fill("Evidence lab");
    await desk.getByLabel("Team channel").check();
    await desk
      .getByRole("combobox", { name: "Team template" })
      .selectOption("Research");
    await desk.getByLabel("Assign evidence searches").uncheck();
    await desk.getByLabel("Jamie North", { exact: true }).check();
    await desk.getByText("Create channel", { exact: true }).click();
    await expect(
      desk
        .locator(".timeline header")
        .getByRole("button", { name: "Evidence lab" }),
    ).toBeVisible();
    const team = (
      await guest
        .from("conversations")
        .select("id,private,category")
        .eq("workspace_id", w)
        .eq("name", "Evidence lab")
        .single()
    ).data!;
    expect(team).toMatchObject({ private: true, category: "Teams" });
    const starters = await guest
      .from("channel_items")
      .select("title")
      .eq("conversation_id", team.id)
      .order("title");
    expect(starters.data).toEqual([
      { title: "Define the research question" },
      { title: "Review citations and source quality" },
    ]);
    await desk
      .getByRole("group", { name: "Channel tabs" })
      .getByRole("button", { name: "Research", exact: true })
      .click();
    await expect(
      desk.getByText("Define the research question", { exact: true }),
    ).toBeVisible();
    await desk.getByText("Team caselists", { exact: true }).click();
    await desk.getByLabel("Caselist title").fill("Season entries");
    await desk
      .getByLabel("Google Sheets link")
      .fill("https://example.test/not-a-sheet");
    await desk.getByText("Post caselist to team").click();
    await expect(desk.getByText(/valid Google Sheets link/)).toBeVisible();
    await desk
      .getByLabel("Google Sheets link")
      .fill(
        "https://docs.google.com/spreadsheets/d/example_test_sheet/edit#gid=17",
      );
    await desk.getByText("Post caselist to team").click();
    await expect(
      desk.getByRole("link", { name: "Season entries" }),
    ).toHaveAttribute("href", /example_test_sheet.*gid=17/);
    expect(
      (await guest.from("messages").select("id").eq("conversation_id", team.id))
        .data,
    ).toHaveLength(1);
    await desk.getByText("Team caselists", { exact: true }).click();
    await desk
      .getByLabel("Research request title")
      .fill("Verify evidence dates");
    await desk.getByText("Assign members").click();
    await desk.getByLabel("Jamie North", { exact: true }).check();
    await desk.getByText("Assign research", { exact: true }).click();
    await expect(
      desk.getByText("Verify evidence dates", { exact: true }),
    ).toBeVisible();
    const request = await guest
      .from("channel_items")
      .select("labels,assignees")
      .eq("conversation_id", team.id)
      .eq("title", "Verify evidence dates")
      .single();
    expect(request.data).toEqual({ labels: ["Research"], assignees: [b.id] });
    await desk
      .getByRole("group", { name: "Channel tabs" })
      .getByRole("button", { name: "Tournament", exact: true })
      .click();
    await desk.getByText("Set up tournament").click();
    await desk.getByLabel("Registration deadline").fill("2027-05-15T11:00");
    await desk
      .getByLabel("Registration instructions")
      .fill("Register with the team captain.");
    await desk.getByLabel("Venue", { exact: true }).fill("West hall");
    await desk.getByLabel("Travel coordination").fill("Meet by the entrance");
    await desk.getByText("Save tournament").click();
    await expect(desk.getByText("Meet by the entrance")).toBeVisible();
    const plans = () =>
      guest
        .from("tournament_plans")
        .select("venue")
        .eq("conversation_id", team.id);
    expect((await plans()).data).toEqual([{ venue: "West hall" }]);
    const updatePlan = {
      c: team.id,
      instructions: "Change",
      trip: "",
      location_name: "",
      drive: null,
      cutoff: new Date().toISOString(),
      expected: 1,
    };
    expect((await guest.rpc("save_tournament", updatePlan)).error).toBeTruthy();
    expect(
      (await owner.rpc("save_tournament", { ...updatePlan, expected: 0 }))
        .error,
    ).toBeTruthy();
    await desk.screenshot({ path: "test-results/tournament.png" });
    const seasonArgs = {
      c: team.id,
      label: "Winter",
      closing: true,
      next_title: null,
      people: [],
    };
    expect((await guest.rpc("team_season", seasonArgs)).error).toBeTruthy();
    expect(
      (
        await owner.rpc("team_season", {
          ...seasonArgs,
          next_title: "planning",
          people: [b.id],
        })
      ).error,
    ).toBeTruthy();
    await desk
      .getByRole("group", { name: "Channel tabs" })
      .getByRole("button", { name: "Season", exact: true })
      .click();
    await desk.getByLabel("Season name").fill("Winter");
    await desk.getByLabel("Start a new private team").check();
    await desk.getByLabel("New team name").fill("Spring evidence");
    await desk.getByLabel("Jamie North", { exact: true }).check();
    desk.once("dialog", (d) => d.accept());
    await desk.getByText("Archive and start new team").click();
    await expect(desk.getByText("Restore team", { exact: true })).toBeVisible();
    expect(
      (
        await guest.rpc("post_message", {
          w,
          c: team.id,
          content: "Closed",
          token: randomUUID(),
        })
      ).error,
    ).toBeTruthy();
    const successor = (
      await guest
        .from("conversations")
        .select("id,private")
        .eq("workspace_id", w)
        .eq("name", "Spring evidence")
        .single()
    ).data!;
    expect(successor.private).toBe(true);
    expect(
      (
        await guest
          .from("messages")
          .select("id")
          .eq("conversation_id", successor.id)
      ).data,
    ).toEqual([]);
    expect(
      (await guest.from("messages").select("id").eq("conversation_id", team.id))
        .data,
    ).toHaveLength(1);
    desk.once("dialog", (d) => d.accept());
    await desk.getByText("Restore team", { exact: true }).click();
    await expect(
      desk.getByText("Archive season", { exact: true }),
    ).toBeVisible();
    sql(
      "delete from participants where conversation_id='" +
        team.id +
        "' and user_id='" +
        b.id +
        "';",
    );
    expect(
      (
        await guest
          .from("channel_items")
          .select("title")
          .eq("conversation_id", team.id)
      ).data,
    ).toEqual([]);
    expect(
      (await guest.from("conversations").select("id").eq("id", team.id)).data,
    ).toEqual([]);
    expect(
      (await guest.from("messages").select("id").eq("conversation_id", team.id))
        .data,
    ).toEqual([]);
    expect((await plans()).data).toEqual([]);
    const chatPoll = (
      await owner.rpc("make_poll", {
        ...sample,
        c: room,
        subject: "Chat practice day?",
        hidden: true,
      })
    ).data;
    const postArgs = {
      w,
      c: room,
      token: randomUUID(),
      kind: "poll",
      target: secret.data,
    };
    expect((await owner.rpc("post_card", postArgs)).error).toBeTruthy();
    expect(
      (
        await owner.rpc("post_card", {
          ...postArgs,
          kind: "event",
          target: privateId,
        })
      ).error,
    ).toBeTruthy();
    await desk.getByText("planning", { exact: false }).first().click();
    await expect(
      desk
        .locator(".timeline header")
        .getByRole("button", { name: "planning" }),
    ).toBeVisible();
    for (const id of [chatPoll, event_id]) {
      await desk.getByText("Share a poll or event").click();
      await desk.getByLabel("Poll or event", { exact: true }).selectOption(id);
      await desk.getByText("Post in chat", { exact: true }).click();
      await expect(
        desk.getByText(
          id === chatPoll ? "Vote or see results" : "Respond to event",
        ),
      ).toBeVisible();
    }
    await mobile.locator("nav").getByText("Home", { exact: true }).click();
    await mobile.locator("nav").getByText("Messages", { exact: true }).click();
    await mobile.getByText("planning", { exact: false }).first().click();
    await mobile.getByText("Vote or see results").click();
    await mobile.getByLabel("Monday").check();
    await mobile.getByText("Submit vote").click();
    await expect(mobile.getByText("Vote recorded.")).toBeVisible();
    expect(
      (await guest.rpc("poll_status", { pid: chatPoll })).data,
    ).toMatchObject({ voted: true, totals: null });
    await mobile.getByText("Vote or see results").click();
    await mobile.getByText("Respond to event").click();
    await mobile.locator(".chat-card select").selectOption("Declined");
    await expect(mobile.locator(".chat-card select")).toHaveValue("Declined");
    expect(
      (
        await owner
          .from("event_responses")
          .select("response")
          .eq("event_id", event_id)
          .eq("person", b.id)
          .single()
      ).data?.response,
    ).toBe("Declined");
    await mobile.screenshot({ path: "test-results/chat-cards.png" });
    await mobile.reload();
    await mobile.locator("nav").getByText("Messages", { exact: true }).click();
    await mobile.getByText("planning", { exact: false }).first().click();
    await expect(mobile.locator(".chat-card")).toHaveCount(2);
    const outsider = await user();
    sql(
      "begin;insert into memberships(workspace_id,user_id,display_name,status,adult_verified_at) values('" +
        w +
        "','" +
        outsider.id +
        "','Morgan Blake','active',now());insert into assignments select workspace_id,'" +
        outsider.id +
        "',id from roles where workspace_id='" +
        w +
        "' and kind='admin';insert into assignments select workspace_id,'" +
        a.id +
        "',id from roles where workspace_id='" +
        w +
        "' and kind='coach';insert into participants values('" +
        w +
        "','" +
        successor.id +
        "','" +
        outsider.id +
        "');commit;",
    );
    const observer = await actorClient(outsider.email);
    for (const page of [mobile, desk]) {
      await page.reload();
      await page.locator("nav").getByText("Messages", { exact: true }).click();
      await page.getByText("Spring evidence", { exact: false }).first().click();
      if (page === mobile)
        await page.getByLabel("Channel view").selectOption("Coaching");
      else
        await page
          .getByRole("group", { name: "Channel tabs" })
          .getByRole("button", { name: "Coaching", exact: true })
          .click();
    }
    await mobile.getByText("New coaching entry").click();
    await mobile
      .getByRole("combobox", { name: "Coach", exact: true })
      .selectOption(a.id);
    await mobile.getByLabel("Entry title").fill("Opening statement");
    await mobile
      .getByLabel("Coaching notes")
      .fill("Please review my delivery.");
    await mobile.getByText("Save private entry").click();
    await expect(mobile.getByText("Please review my delivery.")).toBeVisible();
    await desk.getByText("Refresh portfolio").click();
    await mobile.getByText("Appointment", { exact: true }).click();
    await mobile
      .getByLabel("Appointment time")
      .fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
    await mobile.getByText("Propose appointment").click();
    await expect(mobile.getByText("Appointment · Proposed")).toBeVisible();
    const proposal = (
      await guest.from("coaching_sessions").select("id,submission").single()
    ).data!;
    const confirmArgs = {
      action: "confirm",
      entry_id: proposal.submission,
      session_key: proposal.id,
      proposed: null,
      duration: null,
    };
    expect(
      (await guest.rpc("coaching_session", confirmArgs)).error,
    ).toBeTruthy();
    expect(
      (await observer.rpc("coaching_session", confirmArgs)).error,
    ).toBeTruthy();
    await desk.getByText("Refresh portfolio").click();
    await desk.getByText("Appointment · Proposed").click();
    await desk.getByText("Confirm appointment").click();
    await expect(desk.getByText("Appointment · Confirmed")).toBeVisible();
    const personalEvents = async (api: typeof owner) =>
      api
        .from("channel_items")
        .select("author,title")
        .eq("session_id", proposal.id);
    expect((await personalEvents(guest)).data).toEqual([
      { author: b.id, title: "Coaching session · 30 min" },
    ]);
    expect((await personalEvents(owner)).data).toHaveLength(1);
    expect((await personalEvents(observer)).data).toEqual([]);
    desk.once("dialog", (d) => d.accept());
    await desk.getByText("Cancel appointment").click();
    await expect(desk.getByText("Propose appointment")).toBeVisible();
    expect((await personalEvents(guest)).data).toEqual([]);
    expect((await personalEvents(owner)).data).toEqual([]);
    await desk.getByText("Give feedback", { exact: true }).click();
    await desk
      .getByLabel("Private feedback")
      .fill("Pause before the central claim.");
    await desk.getByText("Optional rubric").click();
    await desk
      .getByRole("combobox", { name: "Delivery", exact: true })
      .selectOption("Strong");
    await desk.getByText("Save private entry").click();
    await expect(
      desk.getByText("Pause before the central claim."),
    ).toBeVisible();
    await mobile.getByText("Refresh portfolio").click();
    await expect(
      mobile.getByText("Pause before the central claim."),
    ).toBeVisible();
    await expect(mobile.getByText(/Delivery · Strong/)).toBeVisible();
    await mobile.getByText("Submit revision", { exact: true }).click();
    await mobile
      .getByLabel("Coaching notes")
      .fill("New delivery with a pause.");
    await mobile.getByText("Save private entry").click();
    await expect(mobile.getByText("New delivery with a pause.")).toBeVisible();
    const portfolio = async (api: typeof owner) =>
      api
        .from("coaching_entries")
        .select("id,kind")
        .eq("conversation_id", successor.id);
    const submissions = (await portfolio(owner)).data!;
    expect(submissions).toHaveLength(3);
    expect((await portfolio(observer)).data).toEqual([]);
    expect(
      (
        await observer.rpc("add_coaching", {
          c: successor.id,
          category: "Feedback",
          mentor: a.id,
          title: "No",
          body: "Unauthorized",
          drive: null,
          prior: submissions.find((x) => x.kind === "Submission")!.id,
        })
      ).error,
    ).toBeTruthy();
    sql(
      "delete from participants where conversation_id='" +
        successor.id +
        "' and user_id='" +
        a.id +
        "';",
    );
    expect((await portfolio(owner)).data).toEqual([]);
    expect((await portfolio(guest)).data).toHaveLength(3);
    await desk.locator("nav").getByText("Handbook", { exact: true }).click();
    await desk.getByText("Add handbook link").click();
    await desk.getByLabel("Handbook title").fill("First meeting guide");
    const guide = "https://docs.google.com/document/d/example_handbook";
    await desk.getByLabel("Drive URL").fill(guide);
    await desk.getByText("Save handbook link").click();
    await expect(
      desk.getByRole("link", { name: "First meeting guide" }),
    ).toBeVisible();
    await mobile.locator("nav").getByText("More", { exact: true }).click();
    await mobile.locator("nav").getByText("Handbook", { exact: true }).click();
    await expect(
      mobile.getByRole("link", { name: "First meeting guide" }),
    ).toHaveAttribute("href", guide);
    expect(
      (
        await guest.rpc("publish_reference", {
          w,
          entry: null,
          heading: "Unauthorized",
          category: "Policies",
          drive: guide,
          ordering: 1,
          hidden: false,
          expected: 0,
        })
      ).error,
    ).toBeTruthy();
    await desk.getByLabel("Edit First meeting guide").click();
    await desk.getByLabel("Retire from handbook").check();
    await desk.getByText("Save handbook link").click();
    await expect(desk.getByRole("heading", { name: "Retired" })).toBeVisible();
    await mobile.getByText("Refresh handbook").click();
    await expect(mobile.getByText("No documents to show.")).toBeVisible();
    const activity = async (days: number) =>
      owner.rpc("workspace_activity", { w, days });
    expect(
      (await guest.rpc("workspace_activity", { w, days: 7 })).error,
    ).toBeTruthy();
    expect((await activity(1)).error).toBeTruthy();
    const publicCount = (
      await owner
        .from("messages")
        .select("id")
        .eq("conversation_id", room)
        .eq("removed", false)
    ).data!.length;
    for (const days of [7, 30, 90]) {
      const result = await activity(days);
      expect(result.error).toBeNull();
      expect(result.data).toMatchObject({
        members: 3,
        channels: 1,
        messages: publicCount,
        days,
        events: 1,
      });
    }
    await desk
      .locator("nav")
      .getByText("Administration", { exact: true })
      .click();
    await desk.getByLabel("Activity period").selectOption("90");
    await expect(
      desk.locator(".metrics").getByText(/last 90 days in channels/),
    ).toBeVisible();
    await expect(
      desk
        .locator(".metrics dl div")
        .filter({ hasText: "Messages including replies" })
        .locator("dd"),
    ).toHaveText(String(publicCount));
    const [reportDownload] = await Promise.all([
      desk.waitForEvent("download"),
      desk.getByRole("button", { name: "Download totals (CSV)" }).click(),
    ]);
    expect(reportDownload.suggestedFilename()).toBe("nexus-activity-90d.csv");
    const totals = (await readFile(await reportDownload.path(), "utf8")).split(
      "\r\n",
    );
    expect(totals).toHaveLength(2);
    expect(totals[0]).toBe(
      "period_days,as_of_utc,members,pending,channels,messages,contributors,replies,tasks,events",
    );
    expect(totals[1]).toMatch(/^90,[0-9T:.Z-]+(,\d+){8}$/);
    expect(Number(totals[1].split(",")[5])).toBe(publicCount);
    const restrictedRoom = (
      await owner.rpc("new_channel", {
        w,
        title: "Private review fixture",
        restricted: true,
        people: [b.id],
      })
    ).data;
    const mid = (
      await owner.rpc("post_message", {
        w,
        c: restrictedRoom,
        token: randomUUID(),
        content: "Version for review",
      })
    ).data;
    await owner
      .rpc("post_message", {
        w,
        c: restrictedRoom,
        token: randomUUID(),
        content: "Other private context",
      })
      .throwOnError();
    await mobile.locator("nav").getByText("Messages", { exact: true }).click();
    await mobile
      .getByText("Private review fixture", { exact: false })
      .first()
      .click();
    await mobile
      .locator(".post")
      .filter({ hasText: "Version for review" })
      .getByLabel("Message actions")
      .click();
    await mobile
      .getByRole("dialog")
      .getByText("Report message", { exact: true })
      .click();
    await mobile
      .getByRole("dialog")
      .getByLabel("Reason for reporting")
      .fill("Please check the original wording.");
    await mobile.getByRole("dialog").getByText("Submit report").click();
    await expect(
      mobile.getByText("This version has been reported."),
    ).toBeVisible();
    expect((await guest.rpc("report_queue", { w })).error).toBeTruthy();
    expect((await owner.rpc("report_queue", { w })).data).toEqual([]);
    const reports = (await observer.rpc("report_queue", { w })).data;
    expect(reports).toHaveLength(1);
    const case_id = reports[0].case_id;
    expect(
      (await observer.rpc("review_report", { case_id, decision: "Dismissed" }))
        .error,
    ).toBeTruthy();
    expect(
      (await owner.rpc("review_report", { case_id, decision: null })).error,
    ).toBeTruthy();
    await owner
      .rpc("revise", { mid, expected: 1, replacement: "Changed after report" })
      .throwOnError();
    expect(
      (
        await observer
          .from("messages")
          .select("id")
          .eq("conversation_id", restrictedRoom)
      ).data,
    ).toEqual([]);
    const reviewer = await browser.newPage();
    try {
      await reviewer.goto("http://127.0.0.1:3000");
      await reviewer.getByLabel("Email address").fill(outsider.email);
      await reviewer.getByLabel("Password", { exact: true }).fill(password);
      await reviewer
        .getByRole("button", { name: "Sign in", exact: true })
        .click();
      await reviewer
        .locator("nav")
        .getByText("Administration", { exact: true })
        .click();
      await reviewer.getByText(/Review report ·/).click();
      await expect(reviewer.getByText("Version for review")).toBeVisible();
      await expect(reviewer.getByText("Other private context")).toHaveCount(0);
      await expect(reviewer.getByText("Changed after report")).toHaveCount(0);
      reviewer.once("dialog", (d) => d.accept());
      await reviewer.getByText("Mark reviewed").click();
      await expect(
        reviewer.getByText("No open reports for you."),
      ).toBeVisible();
    } finally {
      await reviewer.close();
    }
    expect(
      (await observer.rpc("review_report", { case_id, decision: null })).error,
    ).toBeTruthy();
    sql(
      "do $$ begin if (select count(*) from nexus_private.report_audit where workspace_id='" +
        w +
        "')<>3 then raise exception 'Incorrect audit';end if;end $$;",
    );
  } finally {
    await context.close();
    await small.close();
    const cleanup = [
      "read_states",
      "messages",
      "participants",
      "conversations",
      "settings_audit",
      "membership_audit",
      "assignments",
      "roles",
      "memberships",
      "workspaces",
    ]
      .map(
        (t) =>
          "delete from " +
          t +
          " where " +
          (t === "workspaces" ? "id" : "workspace_id") +
          "='" +
          w +
          "';",
      )
      .join("\n");
    sql("begin;" + cleanup + "commit;");
    for (const id of ids) await admin.auth.admin.deleteUser(id);
  }
});
