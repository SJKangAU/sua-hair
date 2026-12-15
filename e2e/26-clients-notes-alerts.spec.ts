// e2e/26-clients-notes-alerts.spec.ts
// Batch 2 (DEC-069 to DEC-072) through the real UI against the Firebase emulators (Auth +
// Firestore + Functions): client notes (add, edit, alert, hint), the appointment note copied into
// the client's history, the alert badge and the popup that must be acknowledged (client page,
// timeline, booking drawer, booking form), finding a client by mobile number or name in the
// staff booking form without ever making a duplicate, the heart on a booking the client asked a
// stylist for, the badge thresholds in Manage and the badge filters, and what a stylist sees.
// Fake people only. TC-170 .. TC-179.
import { expect, test, type Page } from "@playwright/test";
import { connectEnv, readCollection, seedEmulator, setClaims } from "./seed";
import { addDaysIso, submitDetails, tap, toDetailsStep, todayIso, upcoming } from "./helpers";
import { dialog, gotoToday, newAdminPage, openNewBooking } from "./admin";
import { buildClient, clientCardOf } from "../src/lib/clients";

test.use({ viewport: { width: 1300, height: 1300 } });
test.describe.configure({ mode: "serial" });

const TODAY = todayIso();
const ago = (days: number) => addDaysIso(TODAY, -days);
const DAY = upcoming(4); // a Thursday: the salon is open and Steve works

interface Seed {
  phone: string;
  name: string;
  visits?: { id: string; date: string; status?: string; time?: string; requested?: boolean; price?: number }[];
  alerts?: string[]; // alert notes, written as notes (the server turns them into the client's alerts)
  allergies?: string;
}

const bookingDoc = (phone: string, name: string, v: NonNullable<Seed["visits"]>[number]) => ({
  bookingType: "customer",
  status: v.status ?? "completed",
  customerName: name,
  customerNameLower: name.toLowerCase(),
  customerPhone: phone,
  clientId: phone,
  stylistId: "steve",
  stylistName: "Steve Hwang",
  stylistLevel: "director",
  serviceId: "mens-cut",
  serviceName: "Men's Cut",
  servicePrice: v.price ?? 75,
  services: [{ id: "mens-cut", name: "Men's Cut", price: v.price ?? 75, activeTime: 45, restTime: 0, totalTime: 45 }],
  activeTime: 45,
  restTime: 0,
  totalTime: 45,
  date: v.date,
  time: v.time ?? "10:00 AM",
  createdAt: `${v.date}T00:00:00.000Z`,
  ...(v.requested ? { requestedStylist: true } : {}),
});

/** Clients, their alert notes and bookings as the server would hold them (rules bypassed; the client and card first). */
async function seed(list: Seed[]): Promise<void> {
  const env = await connectEnv();
  try {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const alertsOf = (c: Seed) => (c.alerts ?? []).map((text, i) => ({ noteId: `alert${i}`, text }));
      for (const c of list) {
        const bookings = (c.visits ?? []).map((v) => ({ id: v.id, ...bookingDoc(c.phone, c.name, v) }));
        const client = buildClient(
          c.phone,
          bookings as never,
          { tags: [], blocked: false, name: c.name, source: "online", createdAt: "2025-01-01T00:00:00.000Z", alerts: alertsOf(c), ...(c.allergies ? { allergies: c.allergies } : {}) },
          TODAY,
          new Date().toISOString(),
        );
        await db.doc(`clients/${c.phone}`).set(client);
        await db.doc(`clientCards/${c.phone}`).set(clientCardOf(client, c.phone));
        for (const a of alertsOf(c)) {
          await db.doc(`clients/${c.phone}/notes/${a.noteId}`).set({
            text: a.text, authorUid: "seed", authorName: "Seed Author", createdAt: "2026-11-01T00:00:00.000Z", pinned: false, alert: true,
          });
        }
      }
      for (const c of list) {
        for (const v of c.visits ?? []) {
          const { id, ...data } = { id: v.id, ...bookingDoc(c.phone, c.name, v) };
          await db.doc(`bookings/${id}`).set(data);
          await db.doc(`slotBlocks/${id}`).set({ stylistId: "steve", date: data.date, time: data.time, activeTime: 45, totalTime: 45, restTime: 0, status: data.status });
        }
      }
    });
  } finally {
    await env.cleanup();
  }
}

const CLIENTS: Seed[] = [
  { phone: "0400000001", name: "Jade Lee", visits: [{ id: "j1", date: ago(60) }, { id: "j2", date: ago(10) }] },
  { phone: "0400000002", name: "Jade Leigh", visits: [{ id: "l1", date: ago(20) }] },
  {
    phone: "0400000020", name: "Alex Alert", allergies: "Ammonia",
    alerts: ["Allergic to ammonia - patch test first"],
    visits: [{ id: "a1", date: ago(10) }, { id: "a2", date: DAY, status: "confirmed", time: "10:00 AM" }],
  },
  { phone: "0400000021", name: "Ivy Note", visits: [{ id: "i1", date: DAY, status: "confirmed", time: "11:00 AM" }] },
  { phone: "0400000022", name: "Lo Loyal", visits: [{ id: "o1", date: ago(10) }, { id: "o2", date: ago(30) }] },
  { phone: "0400000023", name: "Hugh Heart", visits: [{ id: "h1", date: DAY, status: "confirmed", time: "12:00 PM", requested: true }] },
];

test.beforeEach(async () => {
  await seedEmulator();
  await seed(CLIENTS);
});

// a click on a block shows its quick actions; "View details" opens the full booking
const openBooking = async (page: Page, name: string) => {
  await page.getByText(name).first().click();
  await page.getByRole("button", { name: "View details" }).click();
};

const openClient = async (page: Page, phone: string) => {
  await page.goto(`/admin/clients/${phone}`);
  await expect(page.getByTestId("client-view")).toBeVisible();
};
const clientDoc = async (phone: string) => (await readCollection("clients")).find((c) => c.id === phone);

test("TC-170 notes: add, edit your own, mark as an alert; the reminder to keep them professional is shown", async ({ browser }) => {
  const { page } = await newAdminPage(browser);
  await openClient(page, "0400000001");
  await expect(page.getByTestId("notes-hint")).toContainText("factual and professional");
  await expect(page.getByTestId("notes-hint")).toContainText("ask to see what is held");

  await page.getByTestId("note-input").fill("Prefers mornings");
  await page.getByTestId("note-add").click();
  await expect(page.getByTestId("note").first()).toContainText("Prefers mornings");

  await page.getByTestId("note").first().getByTestId("note-edit").click();
  await page.getByTestId("note-edit-input").fill("Prefers early mornings");
  await page.getByTestId("note-edit-save").click();
  await expect(page.getByTestId("note")).toHaveCount(1);
  await expect(page.getByTestId("note").first()).toContainText("Prefers early mornings");
  await expect(page.getByTestId("note").first()).toContainText("edited");

  // an alert: the badge and banner appear and the popup must be acknowledged
  await page.getByTestId("note-input").fill("Do not use bleach: reacted last time");
  await page.getByTestId("note-alert-toggle").check();
  await page.getByTestId("note-add").click();
  const popup = page.getByTestId("alert-dialog");
  await expect(popup).toBeVisible();
  await expect(popup).toContainText("Do not use bleach: reacted last time");
  await page.keyboard.press("Escape"); // an alert cannot be dismissed without acknowledging it
  await expect(popup).toBeVisible();
  await page.getByTestId("alert-acknowledge").click();
  await expect(popup).toHaveCount(0);
  await expect(page.getByTestId("alert-banner")).toContainText("Do not use bleach");
  await expect(page.getByTestId("alert-badge").first()).toBeVisible();

  // a note can be switched back to an ordinary one
  await page.getByTestId("note").filter({ hasText: "Do not use bleach" }).getByTestId("note-alert").click();
  await expect(page.getByTestId("alert-banner")).toHaveCount(0);
  await page.context().close();
});

test("TC-171 the appointment note is saved on the booking and copied into the client's history, edited in place", async ({ browser }) => {
  const { page } = await newAdminPage(browser);
  await gotoToday(page, DAY);
  await openBooking(page, "Ivy Note");
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByTestId("staff-note-input").fill("Wants a softer fringe");
  await expect(dialog(page)).toContainText("factual and professional");
  await dialog(page).getByRole("button", { name: /Save changes/ }).click();

  await openClient(page, "0400000021");
  await expect(page.getByTestId("note")).toHaveCount(1);
  const entry = page.getByTestId("note").first();
  await expect(entry).toContainText("Wants a softer fringe");
  await expect(entry.getByTestId("note-booking-link")).toContainText("Men's Cut");
  await expect(entry).toHaveAttribute("data-from-booking", "true");
  await expect(entry.getByTestId("note-edit")).toHaveCount(0); // edited on the booking

  // editing the booking note updates the same entry
  await gotoToday(page, DAY);
  await openBooking(page, "Ivy Note");
  await dialog(page).getByTestId("staff-note-input").fill("Wants a softer fringe and a trim");
  await dialog(page).getByRole("button", { name: /Save changes/ }).click();
  await openClient(page, "0400000021");
  await expect(page.getByTestId("note")).toHaveCount(1);
  await expect(page.getByTestId("note").first()).toContainText("softer fringe and a trim");
  await expect(page.getByTestId("note").first()).toContainText("edited");

  // clearing it removes the entry
  await gotoToday(page, DAY);
  await openBooking(page, "Ivy Note");
  await dialog(page).getByTestId("staff-note-input").fill("");
  await dialog(page).getByRole("button", { name: /Save changes/ }).click();
  await openClient(page, "0400000021");
  await expect(page.getByTestId("note")).toHaveCount(0);
  await page.context().close();
});

test("TC-172 a client with an alert: a badge on the timeline, a popup when the booking is opened", async ({ browser }) => {
  const { page } = await newAdminPage(browser);
  await gotoToday(page, DAY);
  await expect(page.getByText("Alex Alert").first()).toBeVisible();
  await expect(page.getByTestId("alert-badge").first()).toBeVisible(); // on the timeline card
  await expect(page.getByTestId("alert-dialog")).toHaveCount(0); // the badge alone does not interrupt
  await openBooking(page, "Alex Alert");
  const popup = page.getByTestId("alert-dialog");
  await expect(popup).toBeVisible();
  await expect(popup).toContainText("Allergic to ammonia - patch test first");
  await expect(page.getByTestId("alert-text")).toHaveCount(1);
  await page.getByTestId("alert-acknowledge").click();
  await expect(popup).toHaveCount(0);
  await expect(dialog(page).getByTestId("alert-badge")).toBeVisible(); // still marked in the drawer

  // a client with no alert is not interrupted
  await page.keyboard.press("Escape");
  await openBooking(page, "Ivy Note");
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByTestId("alert-dialog")).toHaveCount(0);
  await page.context().close();
});

const fillRest = async (page: Page, o: { time: string }) => {
  const d = dialog(page);
  await d.locator("select").nth(0).selectOption("steve");
  await d.locator("label", { hasText: "Men's Cut" }).locator('input[type="checkbox"]').check();
  await d.locator('input[type="date"]').fill(DAY);
  await d.locator("select").nth(1).selectOption({ label: o.time });
};

test("TC-173 staff find a client by mobile number or name, see badges, alerts and history, then add them to the booking", async ({ browser }) => {
  const { page } = await newAdminPage(browser);
  await gotoToday(page, DAY);
  await openNewBooking(page);
  const finder = page.getByTestId("client-finder-input");

  // fewer than 4 digits is not a search
  await finder.fill("040");
  await expect(page.getByTestId("client-finder-results")).toHaveCount(0);
  await expect(page.getByTestId("client-finder")).toContainText("at least 4 digits");

  // the start of the number: 04.. form finds both Jades? no - only the numbers that start with it
  await finder.fill("04000000 20");
  await expect(page.getByTestId("client-finder-result")).toHaveCount(1);
  await expect(page.getByTestId("client-finder-result")).toContainText("Alex Alert");
  await expect(page.getByTestId("client-finder-result")).toContainText("ALERT");

  // +61 form finds the same client as 04
  await finder.fill("+61 400 000 020");
  await expect(page.getByTestId("client-finder-result")).toHaveCount(1);
  await expect(page.getByTestId("client-finder-result")).toContainText("Alex Alert");

  // pick them: details and history are shown, but nothing is added yet
  await page.getByTestId("client-finder-result").click();
  const preview = page.getByTestId("client-preview");
  await expect(preview).toContainText("Alex Alert");
  await expect(preview.getByTestId("client-preview-alerts")).toContainText("Allergic to ammonia");
  await expect(preview).toContainText("Ammonia");
  await expect(preview.getByTestId("client-preview-history")).toContainText("Men's Cut");
  await expect(page.getByPlaceholder("e.g. Jane Smith")).toHaveValue("");
  await expect(page.getByTestId("alert-dialog")).toHaveCount(0);

  // adding them fills the name and phone, shows the alert badge, and the popup must be acknowledged
  await page.getByTestId("client-use").click();
  await expect(page.getByTestId("alert-dialog")).toBeVisible();
  await expect(page.getByTestId("alert-dialog")).toContainText("Allergic to ammonia");
  await page.getByTestId("alert-acknowledge").click();
  await expect(page.getByPlaceholder("e.g. Jane Smith")).toHaveValue("Alex Alert");
  await expect(page.getByPlaceholder("e.g. 0412 345 678")).toHaveValue("0400000020");
  await expect(dialog(page).getByTestId("alert-badge")).toBeVisible();

  // by name too
  await expect(page.getByTestId("client-finder-input")).toHaveValue("");
  await page.getByTestId("client-finder-input").fill("jade");
  await expect(page.getByTestId("client-finder-result")).toHaveCount(2);
  await page.getByTestId("client-finder-input").fill("lee");
  await expect(page.getByTestId("client-finder-result")).toHaveCount(1);
  await expect(page.getByTestId("client-finder-result")).toContainText("Jade Lee");
  await page.context().close();
});

test("TC-174 a booking for a found client is linked to them; a number with no match makes a new client; never two for one number", async ({ browser }) => {
  const { page } = await newAdminPage(browser);
  await gotoToday(page, DAY);

  // 1. an existing client, found with the +61 form, linked by the booking
  await openNewBooking(page);
  await page.getByTestId("client-finder-input").fill("+61 400 000 022");
  await page.getByTestId("client-finder-result").click();
  await page.getByTestId("client-use").click();
  await fillRest(page, { time: "1:00 PM" });
  await dialog(page).getByRole("button", { name: /Create Walk-in Booking/ }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await readCollection("bookings")).filter((b) => b.customerPhone === "0400000022" && b.date === DAY).length, { timeout: 30_000 }).toBe(1);
  const linked = (await readCollection("bookings")).find((b) => b.customerPhone === "0400000022" && b.date === DAY);
  expect(linked).toMatchObject({ clientId: "0400000022", customerName: "Lo Loyal" });

  // 2. no match: typed by hand in the +61 form, stored normalised, the client is created
  await gotoToday(page, DAY);
  await openNewBooking(page);
  await page.getByTestId("client-finder-input").fill("0400999777");
  await expect(page.getByTestId("client-finder-none")).toBeVisible();
  await page.getByPlaceholder("e.g. Jane Smith").fill("Nina New");
  await page.getByPlaceholder("e.g. 0412 345 678").fill("+61 400 999 777");
  await fillRest(page, { time: "2:00 PM" });
  await dialog(page).getByRole("button", { name: /Create Walk-in Booking/ }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await clientDoc("0400999777"))?.name, { timeout: 30_000 }).toBe("Nina New");

  // 3. the same person again, typed in the 04 form: the same client, not a second
  await gotoToday(page, DAY);
  await openNewBooking(page);
  await page.getByPlaceholder("e.g. Jane Smith").fill("Nina New");
  await page.getByPlaceholder("e.g. 0412 345 678").fill("0400 999 777");
  await fillRest(page, { time: "3:00 PM" });
  await dialog(page).getByRole("button", { name: /Create Walk-in Booking/ }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await readCollection("bookings")).filter((b) => b.customerPhone === "0400999777").length, { timeout: 30_000 }).toBe(2);
  await expect.poll(async () => (await clientDoc("0400999777"))?.bookingCount, { timeout: 30_000 }).toBe(2);
  const clients = await readCollection("clients");
  expect(clients.filter((c) => c.phone === "0400999777")).toHaveLength(1);
  expect(clients.filter((c) => /999777/.test(String(c.phone)))).toHaveLength(1);
  await page.context().close();
});

test("TC-175 the heart: a booking the client asked a stylist for is marked, can't be dragged, and moving it needs a check", async ({ browser }) => {
  const { page } = await newAdminPage(browser);
  await gotoToday(page, DAY);
  await expect(page.getByTestId("requested-heart")).toHaveCount(1); // Hugh's only
  await openBooking(page, "Hugh Heart");
  await expect(dialog(page).getByTestId("requested-heart")).toBeVisible();
  await expect(dialog(page).getByTestId("requested-stylist-toggle")).toBeChecked();

  await dialog(page).getByRole("button", { name: "Reschedule" }).click();
  await dialog(page).locator("label", { hasText: /^Time/ }).locator("select").selectOption({ label: "3:00 PM" });
  await expect(dialog(page).getByTestId("heart-move-confirm")).toContainText("asked for this stylist");
  await expect(dialog(page).getByRole("button", { name: "Move booking" })).toBeDisabled();
  await dialog(page).getByTestId("heart-move-confirm").locator("input").check();
  await expect(dialog(page).getByRole("button", { name: "Move booking" })).toBeEnabled();

  // an ordinary booking has no such check
  await page.keyboard.press("Escape");
  await openBooking(page, "Ivy Note");
  await dialog(page).getByRole("button", { name: "Reschedule" }).click();
  await dialog(page).locator("label", { hasText: /^Time/ }).locator("select").selectOption({ label: "3:00 PM" });
  await expect(dialog(page).getByTestId("heart-move-confirm")).toHaveCount(0);
  await expect(dialog(page).getByRole("button", { name: "Move booking" })).toBeEnabled();
  await page.context().close();
});

test("TC-176 staff set the heart when they book it: the booking is marked and the staff note signs itself", async ({ browser }) => {
  const { page } = await newAdminPage(browser);
  await gotoToday(page, DAY);
  await openNewBooking(page);
  await page.getByPlaceholder("e.g. Jane Smith").fill("Rita Request");
  await page.getByPlaceholder("e.g. 0412 345 678").fill("0400 555 111");
  await fillRest(page, { time: "4:00 PM" });
  await dialog(page).getByTestId("walkin-requested-stylist").check();
  await dialog(page).getByTestId("walkin-staff-note").fill("Asked for Steve by name");
  await dialog(page).getByRole("button", { name: /Create Walk-in Booking/ }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await readCollection("bookings")).find((b) => b.customerPhone === "0400555111")?.requestedStylist, { timeout: 30_000 }).toBe(true);
  const b = (await readCollection("bookings")).find((x) => x.customerPhone === "0400555111");
  expect(b).toMatchObject({ staffNote: "Asked for Steve by name" });
  expect(b?.staffNoteByUid).toBeTruthy();
  // and it reached her history
  await expect.poll(async () => (await readCollection("clients/0400555111/notes")).length, { timeout: 30_000 }).toBe(1);
  await page.context().close();
});

test("TC-177 badges: thresholds are edited in Manage (and validated); the badges and their filters follow", async ({ browser }) => {
  const { page } = await newAdminPage(browser);
  await page.goto("/admin/clients");
  await expect(page.getByTestId("client-directory")).toBeVisible();
  await page.getByTestId("filter-badge-loyal").click();
  await expect(page.getByTestId("client-empty")).toBeVisible(); // 5 visits in 12 months: nobody yet

  await page.goto("/admin/manage?section=policies");
  const loyalVisits = page.getByTestId("client-category-loyalVisits");
  await expect(loyalVisits).toHaveValue("5");
  await expect(page.getByTestId("client-category-highSpendAmount")).toHaveValue("1000");
  await loyalVisits.fill("0");
  await expect(page.getByTestId("client-category-problems")).toContainText("Loyal");
  await expect(page.getByTestId("client-category-save")).toBeDisabled();
  await loyalVisits.fill("2");
  await page.getByTestId("client-category-save").click();
  await expect(page.getByText(/Client badge settings saved/)).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("client-category-loyalVisits")).toHaveValue("2");

  await page.goto("/admin/clients");
  await page.getByTestId("filter-badge-loyal").click();
  await expect(page.getByTestId("client-row").filter({ hasText: "Lo Loyal" })).toBeVisible();
  await expect(page.getByTestId("client-row").filter({ hasText: "Lo Loyal" }).getByTestId("category-loyal")).toBeVisible();
  await expect(page.getByTestId("client-row").filter({ hasText: "Ivy Note" })).toHaveCount(0);

  // the client page shows the badge too
  await openClient(page, "0400000022");
  await expect(page.getByTestId("client-view").getByTestId("category-loyal")).toBeVisible();
  await page.context().close();
});

test("TC-178 a stylist sees alerts and the Loyal / Lapsed badges on their own clients, never High spender or the birthday", async ({ browser }) => {
  // Alex is Loyal and a High spender for this stylist's eyes only if the owner could: make both true
  const env = await connectEnv();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc("privateSettings/clientCategories").set({
      loyalVisits: 1, loyalMonths: 12, lapsedDays: 120, lapsedMinVisits: 2, highSpendAmount: 50, highSpendMonths: 12,
    });
    await db.doc("clients/0400000020").update({ birthday: "03-12" });
  });
  await env.cleanup();
  // a booking write makes the server recompute Alex with the new thresholds
  const bookingEnv = await connectEnv();
  await bookingEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc("bookings/a1").update({ servicePrice: 80 });
  });
  await bookingEnv.cleanup();
  await expect.poll(async () => ((await clientDoc("0400000020"))?.categories as string[] | undefined)?.join(","), { timeout: 30_000 }).toContain("highSpender");

  const signUp = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "steve@suahair.test", password: "E2e-stylist-pass-2", returnSecureToken: true }),
  });
  const uid = ((await signUp.json()) as { localId: string }).localId;
  await setClaims(uid, { role: "stylist", stylistId: "steve" });
  const context = await browser.newContext({ baseURL: "http://127.0.0.1:5174", locale: "en-AU", timezoneId: "Australia/Melbourne", viewport: { width: 1200, height: 1000 } });
  const page = await context.newPage();
  await page.goto("/admin/login");
  await page.getByPlaceholder("admin@suahair.com.au").fill("steve@suahair.test");
  await page.getByPlaceholder("••••••••").fill("E2e-stylist-pass-2");
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/stylist\//);

  await page.goto("/stylist/clients/0400000020");
  await expect(page.getByTestId("client-name")).toHaveText("Alex Alert");
  await expect(page.getByTestId("alert-dialog")).toContainText("Allergic to ammonia");
  await page.getByTestId("alert-acknowledge").click();
  await expect(page.getByTestId("alert-banner")).toBeVisible();
  await expect(page.getByTestId("category-loyal")).toBeVisible();
  await expect(page.getByTestId("category-highSpender")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("High spender");
  await expect(page.getByTestId("client-birthday")).toHaveCount(0);

  // a stylist can add an alert note on their own client
  await page.getByTestId("note-input").fill("Prefers no scalp massage");
  await page.getByTestId("note-alert-toggle").check();
  await page.getByTestId("note-add").click();
  // already acknowledged on this opening, so no second popup: the new alert joins the banner
  await expect(page.getByTestId("alert-banner")).toContainText("Prefers no scalp massage");
  await expect(page.getByTestId("alert-banner")).toContainText("Allergic to ammonia");
  await context.close();
});

test("TC-179 the public page asks what should happen if the stylist can't make it; only \"[Name] only\" puts the heart on", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: "http://127.0.0.1:5174", locale: "en-AU", timezoneId: "Australia/Melbourne" });
  const page = await context.newPage();
  const FRI = upcoming(5); // nothing is seeded on this day

  // 1. a named stylist: the choice shows, defaults to flexible, and a booking made that way has no heart
  await toDetailsStep(page, { services: ["Ladies Cut"], stylist: "Steve", date: FRI, time: "10:00 AM", phone: "0400111001", name: "Flex Customer" });
  await expect(page.getByTestId("stylist-preference")).toContainText("Steve");
  await expect(page.getByTestId("stylist-flexible")).toBeChecked();
  await expect(page.getByTestId("stylist-only")).not.toBeChecked();
  await submitDetails(page, { phone: "0400111001", name: "Flex Customer" });
  await expect(page.getByRole("heading", { name: /Request received/ })).toBeVisible();
  await expect.poll(async () => (await readCollection("bookings")).filter((b) => b.customerPhone === "0400111001").length, { timeout: 30_000 }).toBe(1);
  expect((await readCollection("bookings")).find((b) => b.customerPhone === "0400111001")).not.toHaveProperty("requestedStylist");

  // 2. "Steve only": the booking gets the heart
  await page.goto("/");
  await toDetailsStep(page, { services: ["Ladies Cut"], stylist: "Steve", date: FRI, time: "2:00 PM", phone: "0400111002", name: "Only Customer" });
  await tap(page.getByTestId("stylist-only"));
  await expect(page.getByTestId("stylist-only")).toBeChecked();
  await submitDetails(page, { phone: "0400111002", name: "Only Customer" });
  await expect(page.getByRole("heading", { name: /Request received/ })).toBeVisible();
  await expect.poll(async () => (await readCollection("bookings")).find((b) => b.customerPhone === "0400111002")?.requestedStylist, { timeout: 30_000 }).toBe(true);

  // 3. any available stylist: nothing to ask
  await page.goto("/");
  await toDetailsStep(page, { services: ["Ladies Cut"], stylist: "any", date: FRI, time: "11:00 AM", phone: "0400111003", name: "Any Customer" });
  await expect(page.getByTestId("stylist-preference")).toHaveCount(0);
  await context.close();
});
