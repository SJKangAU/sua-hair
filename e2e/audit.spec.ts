// e2e/audit.spec.ts
// AUDIT FINDING #3 - stale cached services. Each test states the behaviour the
// booking page SHOULD have and currently FAILS. Not part of `test:e2e` or CI:
// run on demand with `npm run test:audit:e2e`.
import { expect, test } from "@playwright/test";
import { connectEnv, readCollection, seedEmulator } from "./seed";
import { toDetailsStep, tap, upcoming } from "./helpers";


const DAY = upcoming(3, 3);

test.beforeEach(async () => {
  await seedEmulator();
});

async function owner(fn: (db: FirebaseFirestore.Firestore) => Promise<void>) {
  const env = await connectEnv();
  await env.withSecurityRulesDisabled(async (ctx) => fn(ctx.firestore() as never));
  await env.cleanup();
}

async function fillAndSubmit(page: import("@playwright/test").Page) {
  await page.getByPlaceholder("e.g. 0412 345 678").fill("0455 123 456");
  await page.getByPlaceholder("Your full name").fill("Stale Cache");
  await page.locator("#booking-consent").evaluate((el: HTMLInputElement) => el.click());
  await tap(page.getByRole("button", { name: "Confirm Booking" }));
  await page.waitForTimeout(2500); // let the write (or a refusal) land
}

test("#3 a service deactivated while the customer was booking is not booked", async ({ page }) => {
  await toDetailsStep(page, { services: ["Men's Cut"], stylist: "Steve", date: DAY, time: "3:00 PM", phone: "", name: "" });
  // the owner deactivates the service while the customer is on the details step
  await owner((db) => db.doc("services/mens-cut").update({ status: "inactive" }) as never);
  await fillAndSubmit(page);
  const bookings = await readCollection("bookings");
  expect(bookings.filter((b) => b.serviceId === "mens-cut")).toHaveLength(0);
});

test("#3 a price changed while the customer was booking is not booked at the old price", async ({ page }) => {
  await toDetailsStep(page, { services: ["Men's Cut"], stylist: "Steve", date: DAY, time: "3:00 PM", phone: "", name: "" });
  await owner((db) => db.doc("services/mens-cut").update({ "price.director": 95 }) as never);
  await fillAndSubmit(page);
  const bookings = await readCollection("bookings");
  // either refused, or booked at the CURRENT price - never the stale $75
  for (const b of bookings) expect(b.servicePrice).toBe(95);
});

test("#3 reloading the page shows current prices (the cache must not outlive a change)", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("body")).toContainText("from $55"); // Men's Cut, junior tier
  await owner((db) => db.doc("services/mens-cut").update({ "price.junior": 65 }) as never);
  await page.reload();
  await expect(page.locator("body")).toContainText("from $65");
});
