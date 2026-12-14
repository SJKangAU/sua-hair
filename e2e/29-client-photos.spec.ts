// e2e/29-client-photos.spec.ts
// Client hair photos: the owner switches them on, a client adds one with their face covered,
// and staff can open it from the booking. Fake people only. TC-187.
import { expect, test } from "@playwright/test";
import { connectEnv, readCollection, seedEmulator } from "./seed";
import { gotoToday, newAdminPage } from "./admin";
import { pickDate, slotButton, submitDetails, tap, throughCallStep, toDetailsStep, upcoming } from "./helpers";

test.use({ viewport: { width: 1300, height: 1500 } });

const DAY = upcoming(3, 3);

test.beforeAll(async () => {
  await seedEmulator();
  const env = await connectEnv();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc("services/colour-regrowth").update({ askHairDetails: true });
  });
  await env.cleanup();
});

test("TC-187 a client's photo reaches staff, and only once the owner asks for photos", async ({ page, browser }) => {
  const { page: owner } = await newAdminPage(browser);
  await owner.goto("/admin/manage?section=photos");
  await owner.getByTestId("photos-enabled").check();
  await owner.getByTestId("photos-save").click();
  await expect(owner.getByText("Client photo settings saved")).toBeVisible();

  // a real picture, made in the browser
  const png = await page.goto("/").then(() =>
    page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 400;
      c.height = 500;
      c.getContext("2d")!.fillRect(50, 50, 200, 200);
      return c.toDataURL("image/png").split(",")[1];
    }),
  );

  const b = { services: ["Colour (Regrowth)"], stylist: "Elly", date: DAY, time: "11:00 AM", phone: "0455 909 808", name: "Pho Tographer" };
  await toDetailsStepWithHair(page, b);
  await expect(page.getByTestId("photo-picker")).toBeVisible();
  await page.getByTestId("photo-current-gallery").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.getByRole("checkbox", { name: "Hide my face" }).check();
  await expect(page.getByRole("slider", { name: /Cover size/ })).toBeVisible();
  await submitDetails(page, b);
  await expect(page.getByTestId("photo-upload")).toHaveText("Your photos were sent.", { timeout: 30_000 });
  await throughCallStep(page);

  await expect.poll(async () => (await readCollection("bookings"))[0]?.photos).toEqual(["current-0"]);
  // the public, who could guess or see a booking id, is given nothing
  const id = (await readCollection("bookings"))[0].id;
  const refused = await page.request.post("http://127.0.0.1:5001/demo-sua-e2e/australia-southeast1/getBookingPhotos", {
    data: { data: { bookingId: id } },
  });
  expect(refused.status()).toBe(403);
  expect(await refused.text()).toContain("PERMISSION_DENIED");

  await gotoToday(owner, DAY);
  await owner.goto(`/admin/today?date=${DAY}&booking=${id}`);
  await tap(owner.getByRole("dialog").getByTestId("show-photos"));
  await expect(owner.getByRole("img", { name: "Client's hair now" })).toBeVisible();
  await owner.context().close();
});

/** Colour asks about the hair first: answer the one required question, then carry on. */
async function toDetailsStepWithHair(page: Parameters<typeof toDetailsStep>[0], b: Parameters<typeof toDetailsStep>[1]) {
  await page.goto("/");
  await tap(page.getByRole("button", { name: /Colour \(Regrowth\)/ }).first());
  await tap(page.getByRole("button", { name: "Continue" }));
  await tap(page.getByTestId("hair-opt-current-history-never"));
  await tap(page.getByTestId("hair-continue"));
  await tap(page.getByTestId("hair-continue"));
  await tap(page.getByRole("button", { name: new RegExp(b.stylist) }).first());
  await pickDate(page, b.date);
  await tap(slotButton(page, b.time));
  await tap(page.getByRole("button", { name: "Review Booking" }));
  await tap(page.getByRole("button", { name: /Confirm & Continue/ }));
}
