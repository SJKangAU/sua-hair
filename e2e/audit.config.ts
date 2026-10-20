// e2e/audit.config.ts - runs ONLY the audit specs (see audit.spec.ts).
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: /audit\.spec\.ts/,
  reporter: [["list"]],
});
