// tests/firestore/audit.test.ts
// ─────────────────────────────────────────────────────────────────────────
// AUDIT FINDINGS - each test states the behaviour the system SHOULD have and
// currently FAILS, proving the problem. Not part of `test:rules`, `test:all` or
// CI: run on demand with `npm run test:audit:rules`. When a finding is fixed,
// its test should pass and move into rules.test.ts.
//
// Numbers refer to the four audit questions: #1 atomicity, #2 server-side
// price/duration validation, #4 role guards vs rules. (#3, the stale cache, is a
// browser behaviour - see e2e/audit.spec.ts.)
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { createTestEnv, validPublicBooking, validSlotBlock } from "./testEnv";

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await createTestEnv();
});
afterAll(async () => {
  await testEnv.cleanup();
});
beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc("users/owner-uid").set({ role: "owner" });
    await db.doc("users/stylist-uid").set({ role: "stylist", stylistId: "stylist-2" });
    // the salon's real catalogue: one 60-minute, $100 service for senior stylists
    await db.doc("services/svc-1").set({
      name: "Colour + Cut",
      status: "active",
      activeTime: 45,
      restTime: 30,
      totalTime: 75,
      price: { director: 150, senior: 100, junior: 80 },
    });
    await db.doc("stylists/stylist-1").set({ name: "Alex", level: "senior", status: "active" });
    await db.doc("bookings/bk-1").set(validPublicBooking({ stylistId: "stylist-1" }));
    await db.doc("slotBlocks/bk-1").set(validSlotBlock({ stylistId: "stylist-1" }));
    await db.doc("customerLookups/0412345678").set({ name: "Jane", lastVisit: "2026-08-01", visitCount: 3 });
    await db.doc("bookings/bk-other").set(
      validPublicBooking({ stylistId: "stylist-1", customerName: "Someone Else", customerPhone: "0499999999" }),
    );
  });
});

// ── #4 role guards vs rules ──────────────────────────────────────────────────
// The UI only lets an owner into /admin and a stylist into /stylist/schedule,
// and shows Analytics to the owner only. firestore.rules treats ANY signed-in
// account as staff (isStaff() = request.auth != null).

describe("#4 an account with no role document is not staff", () => {
  const nobody = () => testEnv.authenticatedContext("nobody-uid").firestore();

  it("cannot read bookings (customer names, phones, notes)", async () => {
    await assertFails(nobody().doc("bookings/bk-1").get());
    await assertFails(nobody().collection("bookings").get());
  });

  it("cannot read customer records", async () => {
    await assertFails(nobody().doc("customerLookups/0412345678").get());
  });

  it("cannot change a service price", async () => {
    await assertFails(nobody().doc("services/svc-1").update({ "price.senior": 0 }));
  });

  it("cannot cancel or delete a booking", async () => {
    await assertFails(nobody().doc("bookings/bk-1").update({ status: "cancelled" }));
    await assertFails(nobody().doc("bookings/bk-1").delete());
  });
});

describe("#4 a stylist account is limited to what the stylist screen needs", () => {
  const stylist = () => testEnv.authenticatedContext("stylist-uid").firestore();

  it("cannot read another stylist's bookings (the UI only queries their own)", async () => {
    // bk-1 belongs to stylist-1; this account is stylist-2
    await assertFails(stylist().doc("bookings/bk-1").get());
  });

  it("cannot list every booking (this is the Analytics / finance query)", async () => {
    await assertFails(stylist().collection("bookings").get());
  });

  it("cannot change prices, services or opening hours (owner-only screens)", async () => {
    await assertFails(stylist().doc("services/svc-1").update({ "price.senior": 1 }));
    await assertFails(stylist().doc("salonSettings/main").set({ dateOverrides: {} }));
  });

  it("cannot delete a booking or a stylist", async () => {
    await assertFails(stylist().doc("bookings/bk-1").delete());
    await assertFails(stylist().doc("stylists/stylist-1").delete());
  });

  it("cannot read the customer visit records", async () => {
    await assertFails(stylist().doc("customerLookups/0412345678").get());
  });

  it("cannot read another recipient's notifications", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("notifications/n1").set({
        recipientId: "owner", recipientType: "owner", message: "x", read: false, createdAt: "2026-01-01T00:00:00Z",
      });
    });
    await assertFails(stylist().doc("notifications/n1").get());
  });
});

// ── #2 server-side validation of what a public booking claims ────────────────
// The public rule checks types only. A visitor can talk to Firestore directly
// with the public web config, so anything the form computes can be forged.

const publicBatch = (booking: Record<string, unknown>, slot?: Record<string, unknown>) => {
  const db = testEnv.unauthenticatedContext().firestore();
  const b = db.batch();
  b.set(db.doc("bookings/forged"), booking);
  if (slot) b.set(db.doc("slotBlocks/forged"), slot);
  return b.commit();
};

describe("#2 a public booking's price and duration are not trusted", () => {
  const forged = (over: Record<string, unknown>) =>
    validPublicBooking({
      stylistId: "stylist-1",
      serviceId: "svc-1",
      services: [{ id: "svc-1", name: "Colour + Cut", price: 100, activeTime: 45, restTime: 30, totalTime: 75 }],
      ...over,
    });

  it("rejects a $0 price for a service that costs $100", async () => {
    const b = forged({ servicePrice: 0 });
    await assertFails(publicBatch(b, validSlotBlock({ stylistId: "stylist-1" })));
  });

  it("rejects a 15-minute duration for a 75-minute service", async () => {
    const b = forged({ activeTime: 15, restTime: 0, totalTime: 15 });
    const s = validSlotBlock({ stylistId: "stylist-1", activeTime: 15, restTime: 0, totalTime: 15 });
    await assertFails(publicBatch(b, s));
  });

  it("rejects a total that is not active + rest", async () => {
    const b = forged({ activeTime: 45, restTime: 30, totalTime: 5 });
    await assertFails(publicBatch(b, validSlotBlock({ stylistId: "stylist-1", activeTime: 45, restTime: 30, totalTime: 5 })));
  });

  it("rejects zero, negative or absurd durations and prices", async () => {
    for (const over of [
      { activeTime: 0, restTime: 0, totalTime: 0 },
      { activeTime: -60, restTime: 0, totalTime: -60 },
      { activeTime: 5000, restTime: 0, totalTime: 5000 },
      { servicePrice: -50 },
      { servicePrice: 1e9 },
    ]) {
      await assertFails(publicBatch(forged(over), validSlotBlock({ stylistId: "stylist-1" })));
    }
  });

  it("rejects fields a customer must never set (history, flags, arrival)", async () => {
    await assertFails(
      publicBatch(
        forged({ flagged: true, history: [{ at: "x", type: "status", label: "Confirmed" }], arrivedAt: "2026-01-01T00:00:00Z" }),
        validSlotBlock({ stylistId: "stylist-1" }),
      ),
    );
  });

  it("rejects a booking for a stylist that does not exist", async () => {
    await assertFails(publicBatch(forged({ stylistId: "no-such-stylist" }), validSlotBlock({ stylistId: "no-such-stylist" })));
  });

  it("(control) the booking form's own honest payload is accepted", async () => {
    // 75 min, $100 for a senior stylist: what the form really sends
    await assertSucceeds(
      publicBatch(
        forged({ servicePrice: 100, activeTime: 45, restTime: 30, totalTime: 75 }),
        validSlotBlock({ stylistId: "stylist-1", activeTime: 45, restTime: 30, totalTime: 75 }),
      ),
    );
  });
});

// ── #1 the booking and its slotBlock must exist together ─────────────────────
// Every code path writes them atomically, but the rules do not require it, so a
// direct write can create one without the other.

describe("#1 a slotBlock and its booking cannot exist without each other", () => {
  it("an anonymous visitor cannot create a slotBlock that has no booking (it would block a stylist's slot with nothing behind it)", async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(
      db.doc("slotBlocks/fake-1").set(
        validSlotBlock({ stylistId: "stylist-1", date: "2026-08-05", time: "10:00 AM", totalTime: 480, activeTime: 480, restTime: 0 }),
      ),
    );
  });

  it("a slotBlock must match its booking (same stylist, date, time, durations)", async () => {
    const b = validPublicBooking({ stylistId: "stylist-1", activeTime: 45, restTime: 30, totalTime: 75 });
    const s = validSlotBlock({ stylistId: "stylist-1", activeTime: 5, restTime: 0, totalTime: 5 }); // claims 5 min
    await assertFails(publicBatch(b, s));
  });

  it("a public booking cannot be created without its slotBlock (it would be invisible to availability and double-bookable)", async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(db.doc("bookings/no-block").set(validPublicBooking({ stylistId: "stylist-1" })));
  });
});
