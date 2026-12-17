import { test, expect } from "@playwright/test";
test("offline navigation is isolated from private data", async ({
  browser,
}) => {
  test.setTimeout(60000);
  const context = await browser.newContext({
    viewport: { width: 375, height: 760 },
  });
  try {
    const page = await context.newPage();
    const origin = "http://127.0.0.1:3000";
    await page.goto(origin);
    await expect(page.getByLabel("Email address")).toBeVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      localStorage.setItem("fixture", "do-not-render-this");
    });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const manifest = await (
      await context.request.get(origin + "/manifest.webmanifest")
    ).json();
    expect(manifest.display).toBe("standalone");
    for (const icon of manifest.icons) {
      const response = await context.request.get(origin + icon.src);
      expect(response.headers()["content-type"]).toContain("image/png");
      const png = await response.body();
      expect(png.readUInt32BE(16) + "x" + png.readUInt32BE(20)).toBe(
        icon.sizes,
      );
    }
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /offline/ })).toBeVisible();
    expect(await page.content()).not.toContain("do-not-render-this");
    expect(await page.evaluate(() => caches.keys())).toEqual([]);
    await page.screenshot({ path: "test-results/offline.png" });
    await context.setOffline(false);
    await page.getByText("Try again").click();
    await expect(page.getByLabel("Email address")).toBeVisible();
  } finally {
    await context.close();
  }
});
