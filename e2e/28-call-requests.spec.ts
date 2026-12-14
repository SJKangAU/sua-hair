// e2e/28-call-requests.spec.ts
// Call-back requests (DEC-079, DEC-080): the client sees the owner's notice and says when to
// ring; a stylist who does NOT manage bookings can still take the call; approval waits for it.
// Fake people only. TC-185, TC-186.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { connectEnv, readCollection, seedEmulator } from "./seed";
import { BASE_URL, newAdminPage } from "./admin";
import { submitDetails, tap, toDetailsStep, upcoming } from "./helpers";

test.describe.configure({ mode: "serial" });

const PASSWORD = "E2e-stylist-pass-6";
const STEVE = "steve@suahair.test";
const DAY = upcoming(3, 3);

test.beforeAll(async () => {
  await seedEmulator();
  const env = await connectEnv();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc("salonSettings/callSettings").set({ triggerServiceIds: ["ladies-cut"] });
  });
  await env.cleanup();
  await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: STEVE, password: PASSWORD, returnSecureToken: true }),
  });
});

async function stylistSignsIn(browser: Browser): Promise<{ page: Page; messages: string[] }> {
  const context = await browser.newContext({ baseURL: BASE_URL, locale: "en-AU", timezoneId: "Australia/Melbourne" });
  const page = await context.newPage();
  const messages: string[] = [];
  page.on("console", (m) => messages.push(`[${m.type()}] ${m.text()}`));
  await page.goto("/admin/login");
  await page.getByPlaceholder("admin@suahair.com.au").fill(STEVE);
  await page.getByPlaceholder("••••••••").fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/stylist\/schedule/);
  return { page, messages };
}

const theBooking = async () => (await readCollection("bookings")).find((b) => b.customerName === "Cara Caller");
const theCall = async () => (await readCollection("calls"))[0];

test("TC-185 a client who needs a call sees the notice, chooses when, and is told it is not confirmed", async ({ page }) => {
  const b = { services: ["Ladies Cut"], stylist: "Yuto", date: DAY, time: "11:00 AM", phone: "0455 777 888", name: "Cara Caller" };
  await toDetailsStep(page, b);
  await submitDetails(page, b);

  await expect(page.getByRole("dialog")).toContainText("Please read before we call");
  await page.getByRole("button", { name: "I understand" }).click();
  await expect(page.getByRole("heading", { name: "When should we call you?" })).toBeVisible();

  // leaving early warns first, and lets them come back
  await tap(page.getByRole("button", { name: "Skip" }));
  await expect(page.getByRole("dialog")).toContainText("Your booking isn't confirmed yet");
  await page.getByRole("button", { name: "Choose a call time" }).click();

  await page.getByRole("radio", { name: "Choose a day and time" }).check();
  await page.getByLabel(/Anything we should know/).fill("Text me first");
  await tap(page.getByRole("button", { name: "Call me then" }));

  await expect(page.getByRole("heading", { name: /Request received/ })).toBeVisible();
  await expect(page.getByText(/We aim to call you on .* to confirm/)).toBeVisible();

  expect(await theBooking()).toMatchObject({ status: "pending", callStatus: "needed" });
  expect(await theCall()).toMatchObject({ status: "waiting", preferenceDefaulted: false, note: "Text me first" });
});

test("TC-186 any stylist can take the call, and the owner can approve once it is recorded", async ({ browser }) => {
  // give Steve a stylist login, without "Manage all bookings"
  const { page: owner } = await newAdminPage(browser);
  await owner.goto("/admin/manage?section=access");
  await owner.getByTestId("team-add-email").fill(STEVE);
  await owner.getByTestId("team-add-stylist").selectOption("steve");
  await owner.getByTestId("team-add-submit").click();
  await expect(owner.getByText("Stylist access given.").last()).toBeVisible();

  const { page: steve, messages } = await stylistSignsIn(browser);
  await expect(steve.getByTestId("call-alert")).toContainText("Cara Caller");
  await steve.getByTestId("call-alert").getByRole("button", { name: "I'll call" }).click();
  await expect.poll(async () => (await theCall())?.status).toBe("claimed");
  await steve.getByRole("button", { name: "Called, confirmed" }).click();
  await expect.poll(async () => (await theCall())?.status).toBe("done");
  await expect.poll(async () => (await theBooking())?.callStatus).toBe("done");
  expect(messages.filter((m) => /permission|insufficient|denied/i.test(m))).toEqual([]);
  await steve.context().close();

  await owner.goto("/admin/approvals");
  await owner.getByRole("button", { name: /^(Approve|Confirm)/ }).first().click();
  await expect.poll(async () => (await theBooking())?.status).toBe("confirmed");
  await owner.context().close();
});
