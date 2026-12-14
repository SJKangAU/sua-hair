// e2e/27-stylist-manages-bookings.spec.ts
// A stylist the owner lets "manage all bookings": Today, Approvals and Bookings open for
// them with every stylist's bookings and no permission errors, they can approve a colleague's
// request, owner-only pages stay closed, and a stylist without it gets none of this.
// Fake people only. TC-181, TC-182.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { insertBooking, readCollection, seedEmulator } from "./seed";
import { BASE_URL, fillWalkin, newAdminPage, openNewBooking, submitWalkin } from "./admin";
import { upcoming } from "./helpers";

test.use({ viewport: { width: 1300, height: 1400 } });
test.describe.configure({ mode: "serial" });

const PASSWORD = "E2e-stylist-pass-5";
const STEVE = "steve@suahair.test";
const DAY = upcoming(3, 3);

async function signUp(email: string): Promise<void> {
  await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  });
}

async function stylistSignsIn(browser: Browser, email: string): Promise<{ page: Page; messages: string[] }> {
  const context = await browser.newContext({ baseURL: BASE_URL, locale: "en-AU", timezoneId: "Australia/Melbourne", viewport: { width: 1300, height: 1400 } });
  const page = await context.newPage();
  const messages: string[] = [];
  page.on("console", (m) => messages.push(`[${m.type()}] ${m.text()}`));
  await page.goto("/admin/login");
  await page.getByPlaceholder("admin@suahair.com.au").fill(email);
  await page.getByPlaceholder("••••••••").fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/(admin|stylist)\/(today|schedule)/);
  return { page, messages };
}

const yutosRequest = {
  bookingType: "customer",
  status: "pending",
  customerName: "Pia Pending",
  customerPhone: "0411222333",
  stylistId: "yuto",
  stylistName: "Yuto Hirakawa",
  stylistLevel: "senior",
  requestedStylistId: "yuto",
  serviceId: "mens-cut",
  serviceName: "Men's Cut",
  servicePrice: 70,
  activeTime: 30,
  restTime: 0,
  totalTime: 30,
  date: DAY,
  time: "11:00 AM",
  createdAt: new Date().toISOString(),
};

async function ownerGrantsSteve(browser: Browser, allowAll: boolean): Promise<void> {
  const { page: owner } = await newAdminPage(browser);
  await owner.goto("/admin/manage?section=access");
  await owner.getByTestId("team-add-email").fill(STEVE);
  await owner.getByTestId("team-add-stylist").selectOption("steve");
  await owner.getByTestId("team-add-submit").click();
  await expect(owner.getByText("Stylist access given.").last()).toBeVisible();
  if (allowAll) {
    await owner.getByTestId("team-defaults-cap-manageBookings").check();
    await owner.getByTestId("team-defaults-save").click();
    await expect(owner.getByText("Saved. Every stylist's screens update in a moment.")).toBeVisible();
    await expect.poll(async () => (await readCollection("users")).find((u) => u.email === STEVE)?.effectiveCaps).toEqual(["manageBookings"]);
  }
  await owner.context().close();
}

test.beforeEach(async () => {
  await seedEmulator();
  await signUp(STEVE);
  await insertBooking("yuto-pending", yutosRequest);
});

test("TC-181 a stylist who manages bookings uses Today, Approvals and Bookings for everyone's bookings", async ({ browser }) => {
  await ownerGrantsSteve(browser, true);
  const { page, messages } = await stylistSignsIn(browser, STEVE);

  // signing in lands on Today: the working tabs and a way back to their own day, and none of the owner's pages
  await page.waitForURL(/\/admin\/today/);
  await expect(page.getByRole("link", { name: /^Approvals/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "My day" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Analytics" })).toHaveCount(0);
  await expect(page.getByRole("navigation").getByRole("link", { name: "Manage" })).toHaveCount(0);

  // their own page links back to everyone's bookings
  await page.getByRole("link", { name: "My day" }).first().click();
  await page.waitForURL(/\/stylist\/schedule/);
  await page.getByTestId("stylist-all-bookings").click();
  await page.waitForURL(/\/admin\/today/);

  // Yuto's request is visible, and shows that the client asked for Yuto
  await page.goto("/admin/approvals");
  await expect(page.getByText("Pia Pending").first()).toBeVisible();
  await expect(page.getByTestId("stylist-requested").first()).toContainText("Requested Yuto");
  await page.goto("/admin/bookings");
  await expect(page.getByText("Pia Pending").first()).toBeVisible();

  // and Steve can approve it
  await page.goto("/admin/approvals");
  await page.getByRole("button", { name: /^(Approve|Confirm)/ }).first().click();
  await expect.poll(async () => (await readCollection("bookings")).find((b) => b.id === "yuto-pending")?.status).toBe("confirmed");

  // the direct-write paths work for him too (the same writes the owner's screens make)
  const doc = async (id: string) => (await readCollection("bookings")).find((b) => b.id === id);
  const { requestedStylistId: _asked, ...anyRequest } = yutosRequest; // a client who chose "Any"
  void _asked;
  await insertBooking("yuto-cut", { ...anyRequest, status: "confirmed", customerName: "Cleo Cancel", time: "1:00 PM", assignedAutomatically: true });
  //   cancel, then undo (the cancel and restore commands)
  await page.goto(`/admin/today?date=${DAY}&booking=yuto-cut`);
  await page.getByRole("button", { name: "Cancel booking" }).click();
  await expect.poll(async () => (await doc("yuto-cut"))?.status).toBe("cancelled");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await doc("yuto-cut"))?.status).toBe("confirmed");
  //   move Yuto's requested booking to himself: asks first, then moves it (a slot-locked direct write)
  await page.goto(`/admin/today?date=${DAY}&booking=yuto-pending`);
  await page.getByRole("button", { name: "Reschedule" }).click();
  await page.locator("select").filter({ hasText: "Steve" }).last().selectOption("steve");
  page.once("dialog", (d) => {
    expect(d.message()).toContain("asked for Yuto");
    void d.accept();
  });
  await page.getByRole("button", { name: /^Move/ }).click();
  await expect.poll(async () => (await doc("yuto-pending"))?.stylistId).toBe("steve");
  expect((await doc("yuto-pending"))?.requestedStylistId).toBe("yuto"); // who was asked for is remembered
  //   add a walk-in
  await page.goto(`/admin/today?date=${DAY}`);
  await openNewBooking(page);
  await fillWalkin(page, { name: "Wendy Walkin", stylistId: "yuto", services: ["Men's Cut"], date: DAY, time: "3:00 PM" });
  await submitWalkin(page);
  await expect.poll(async () => (await readCollection("bookings")).some((b) => b.customerName === "Wendy Walkin")).toBe(true);
  //   Clients takes him to his own clients: the whole directory is the owner's
  await page.goto("/admin/clients");
  await page.waitForURL(/\/stylist\/clients/);
  await expect(page.getByRole("heading", { name: /Clients/i }).first()).toBeVisible();

  // owner-only pages send him back to Today
  await page.goto("/admin/manage");
  await page.waitForURL(/\/admin\/today/);
  await page.goto("/admin/analytics");
  await page.waitForURL(/\/admin\/today/);

  expect(messages.filter((m) => /permission|insufficient|denied/i.test(m))).toEqual([]);
  await page.context().close();
});

test("TC-182 a stylist who does not manage bookings gets no admin pages", async ({ browser }) => {
  await ownerGrantsSteve(browser, false);
  const { page } = await stylistSignsIn(browser, STEVE);
  await expect(page.getByTestId("stylist-all-bookings")).toHaveCount(0);
  await page.goto("/admin/approvals");
  await page.waitForURL(/\/stylist\/schedule/);
  expect((await readCollection("bookings")).find((b) => b.id === "yuto-pending")?.status).toBe("pending");
  await page.context().close();
});
