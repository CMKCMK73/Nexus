import { test, expect } from "@playwright/test";
test("unsolicited Drive callback clears the URL without exchanging a code", async ({
  page,
}) => {
  const origin = "http://127.0.0.1:3000";
  let exchanges = 0;
  await page.route("**/api/drive", (route) => {
    exchanges++;
    return route.abort();
  });
  const response = await page.goto(
    origin + "/drive-return?code=synthetic-no-trace-2359&state=unknown",
  );
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response?.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByText(/unavailable or cancelled/)).toBeVisible();
  await expect(page).toHaveURL(origin + "/drive-return");
  expect(exchanges).toBe(0);
});
