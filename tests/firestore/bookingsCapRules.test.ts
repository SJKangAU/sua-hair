// tests/firestore/bookingsCapRules.test.ts
// A stylist the owner lets "manage all bookings" (the `bookings` code in the caps claim,
// written only by the Admin SDK) can read and change every stylist's bookings and take the
// stylist-day locks the owner's screens take. They still cannot delete, touch prices or
// settings, or read client records. A stylist without it keeps the old limits: their own
// bookings, status changes only. `npm run test:rules`.
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { createTestEnv, validSlotBlock } from "./testEnv";
import { DATE, STYLIST, seed, walkin } from "./adminHelpers";

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await createTestEnv();
});
afterAll(async () => {
  await env.cleanup();
});

// The signed-in stylist is stylist-1; the booking below belongs to a colleague (STYLIST).
const as = (caps?: string[]) =>
  env
    .authenticatedContext("stylist-uid", { role: "stylist", stylistId: "stylist-1", ...(caps ? { caps } : {}) })
    .firestore();
const manager = () => as(["bookings"]);
const plain = () => as();
const unrelatedCaps = () => as(["msg", "winback", "timeoff", "records"]);

beforeEach(async () => {
  await env.clearFirestore();
  await seed(env, "theirs", { stylistId: STYLIST, bookingType: "customer", customerName: "Client Of Steve" });
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc("waitlist/w1").set({ customerName: "Wait", status: "pending" });
    await ctx.firestore().doc("stylistDayLocks/2026-12-01_stylist-steve").set({ version: 1, updatedAt: "2026-12-01T00:00:00.000Z" });
  });
});

describe("a stylist who manages all bookings", () => {
  it("reads every stylist's bookings, one by one and as an unfiltered list", async () => {
    const db = manager();
    await assertSucceeds(db.doc("bookings/theirs").get());
    await assertSucceeds(db.collection("bookings").get());
    await assertSucceeds(db.collection("bookings").where("date", "==", DATE).get());
  });

  it("moves a colleague's booking and its availability projection, under the day lock", async () => {
    const db = manager();
    await assertSucceeds(db.doc("bookings/theirs").update({ stylistId: "stylist-1", stylistName: "Me", time: "11:00 AM" }));
    await assertSucceeds(db.doc("slotBlocks/theirs").update({ stylistId: "stylist-1", time: "11:00 AM" }));
    await assertSucceeds(db.doc("stylistDayLocks/2026-12-01_stylist-steve").get());
    await assertSucceeds(db.doc("stylistDayLocks/2026-12-01_stylist-steve").set({ version: 2, updatedAt: "2026-12-01T01:00:00.000Z" }));
  });

  it("adds a walk-in and its projection, and a notification, and reads and updates the waitlist", async () => {
    const db = manager();
    const b = walkin({ customerName: "New Walk In", time: "2:00 PM" });
    await assertSucceeds(db.doc("bookings/new").set(b));
    await assertSucceeds(db.doc("slotBlocks/new").set(validSlotBlock(b)));
    await assertSucceeds(db.doc("notifications/n1").set({ recipientId: "owner", type: "x", read: false }));
    await assertSucceeds(db.doc("waitlist/w1").get());
    await assertSucceeds(db.doc("waitlist/w1").update({ status: "contacted" }));
  });

  it("still cannot write a bad status, delete a booking or its projection, or create a waitlist entry", async () => {
    const db = manager();
    await assertFails(db.doc("bookings/theirs").update({ status: "bogus" }));
    await assertFails(db.doc("bookings/theirs").delete());
    await assertFails(db.doc("slotBlocks/theirs").delete());
    await assertFails(db.doc("waitlist/w2").set({ customerName: "x" }));
  });

  it("gets nothing else of the owner's: prices, settings, the stylist roster, client records, roles", async () => {
    const db = manager();
    await assertFails(db.doc("services/cut").set({ name: "Cut" }));
    await assertFails(db.doc("stylists/stylist-1").update({ name: "Renamed" }));
    await assertFails(db.doc("salonSettings/main").set({ x: 1 }));
    await assertFails(db.doc("privateSettings/notifications").get());
    await assertFails(db.doc("clients/0411111111").get());
    await assertFails(db.doc("customerLookups/0411111111").get());
    await assertFails(db.doc("users/stylist-uid").set({ role: "owner" }));
  });
});

describe("a stylist without it", () => {
  it("cannot read a colleague's booking or list everyone's", async () => {
    for (const db of [plain(), unrelatedCaps()]) {
      await assertFails(db.doc("bookings/theirs").get());
      await assertFails(db.collection("bookings").get());
    }
  });

  it("cannot move a colleague's booking, take a day lock, or touch the waitlist", async () => {
    for (const db of [plain(), unrelatedCaps()]) {
      await assertFails(db.doc("bookings/theirs").update({ time: "11:00 AM" }));
      await assertFails(db.doc("slotBlocks/theirs").update({ time: "11:00 AM" }));
      await assertFails(db.doc("stylistDayLocks/2026-12-01_stylist-steve").get());
      await assertFails(db.doc("stylistDayLocks/x").set({ version: 1, updatedAt: "2026-12-01T00:00:00.000Z" }));
      await assertFails(db.doc("waitlist/w1").get());
      await assertFails(db.doc("bookings/new").set(walkin()));
    }
  });
});
