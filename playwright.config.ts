import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  use: { channel: "chrome", actionTimeout: 10000 },
  expect: { timeout: 9000 },
});
