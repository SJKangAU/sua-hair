// tests/functions/clientBadgesNotes.test.ts
// DEC-069 / 065 / 066 on the server, against the Firestore emulator: the Loyal / Lapsed /
// High spender badges and the first / last visit dates kept with the client (booking commands,
// the trigger, the nightly settle), alerts carried from notes to the client and its card, the
// appointment note copied into the client's history (one entry per booking, edited in place,
// removed when cleared, never bringing back a deleted client), and the heart on a booking made
// for a named stylist. Fake people only. `npm run test:functions`.
import { beforeEach, describe, expect, it } from "vitest";
import { createBookingRequestCore } from "../../functions/src/bookingCommands";
import {
  anonymiseClientCore,
  bookingNoteId,
  clientSyncCore,
  exportClientDataCore,
  recomputeClient,
  settleClients,
  syncBookingNote,
} from "../../functions/src/clients";
import { adminDb, resetEmulators } from "./adminEnv";
import { NOW, at, request, seedBooking, seedSalon } from "./fixtures";

const db = adminDb();
const actor = { uid: "owner-uid", name: "Owner" };
const PHONE = "0400000001";
const client = async (id = PHONE) => (await db.doc(`clients/${id}`).get()).data();
const card = async (id = PHONE) => (await db.doc(`clientCards/${id}`).get()).data();
const bookingOf = async (id: string) => (await db.doc(`bookings/${id}`).get()).data()!;
const notesOf = async (id = PHONE) => (await db.collection(`clients/${id}/notes`).get()).docs.map((d) => ({ id: d.id, ...d.data() }));

// n completed visits for PHONE on the given dates (one booking each)
const visits = async (dates: string[], price = 75) => {
  for (const [i, date] of dates.entries()) {
    await seedBooking(db, `v${i}`, { bookingType: "walkin", customerPhone: PHONE, customerName: "Jo Citizen", status: "completed", date, servicePrice: price });
  }
  await recomputeClient(db, PHONE, NOW);
};

beforeEach(async () => {
  await resetEmulators();
  await seedSalon(db);
});

describe("badges and the first / last visit dates", () => {
  const FIVE = ["2026-09-01", "2026-09-15", "2026-10-01", "2026-10-15", "2026-11-01"];

  it("5 visits in 12 months is Loyal; first and last visit are the first and last completed dates", async () => {
    await visits(FIVE);
    expect(await client()).toMatchObject({ categories: ["loyal"], firstVisitAt: "2026-09-01", lastVisitAt: "2026-11-01", firstVisit: "2026-09-01", lastVisit: "2026-11-01" });
  });

  it("4 visits is not Loyal, and one visit is never Lapsed however long ago", async () => {
    await visits(FIVE.slice(0, 4));
    expect((await client())!.categories).toEqual([]);
    await resetEmulators();
    await seedSalon(db);
    await visits(["2025-12-05"]);
    expect((await client())!.categories).toEqual([]);
  });

  it("no visit for over 120 days and 2 or more visits is Lapsed", async () => {
    await visits(["2026-01-10", "2026-02-10"]);
    expect((await client())!.categories).toEqual(["lapsed"]);
  });

  it("$1000 spent in the last 12 months is a High spender, and the stylist's card never says so", async () => {
    await visits(["2026-10-01", "2026-10-20"], 500);
    expect((await client())!.categories).toEqual(["highSpender"]);
    expect((await card())!.categories).toEqual([]);
    expect(JSON.stringify(await card())).not.toMatch(/highSpender|totalSpend|1000/);
  });

  it("a client can have more than one badge, and the card shows only Loyal / Lapsed", async () => {
    await visits(["2026-01-05", "2026-01-12", "2026-01-19", "2026-02-02", "2026-02-09"], 250);
    expect((await client())!.categories).toEqual(["loyal", "lapsed", "highSpender"]);
    expect((await card())!.categories).toEqual(["loyal", "lapsed"]);
  });

  it("the owner's thresholds (privateSettings/clientCategories) are used", async () => {
    await db.doc("privateSettings/clientCategories").set({
      loyalVisits: 2, loyalMonths: 12, lapsedDays: 120, lapsedMinVisits: 2, highSpendAmount: 100, highSpendMonths: 12,
    });
    await visits(["2026-10-01", "2026-11-01"]);
    expect((await client())!.categories).toEqual(["loyal", "highSpender"]);
  });

  it("an invalid thresholds document falls back to the defaults rather than switching badges off", async () => {
    await db.doc("privateSettings/clientCategories").set({ loyalVisits: -3, highSpendAmount: "lots" });
    await visits(FIVE);
    expect((await client())!.categories).toEqual(["loyal"]);
  });

  it("the nightly settle moves badges as the date passes, with no booking written", async () => {
    await visits(["2026-01-05", "2026-01-12", "2026-01-19", "2026-02-02", "2026-02-09"]);
    expect((await client())!.categories).toEqual(["loyal", "lapsed"]);
    // 12 months after Feb 1 only two of the visits are still inside the window
    expect(await settleClients(db, at("2027-02-01", "03:30"))).toBe(1);
    expect((await client())!.categories).toEqual(["lapsed"]);
    expect(await settleClients(db, at("2027-02-01", "03:30"))).toBe(0); // nothing more to change
  });

  it("a booking written by the trigger path keeps the badges and dates exact", async () => {
    await seedBooking(db, "w1", { bookingType: "walkin", customerPhone: PHONE, status: "completed", date: "2026-11-01" });
    await clientSyncCore(db, undefined, await bookingOf("w1"), "w1", NOW);
    expect(await client()).toMatchObject({ firstVisitAt: "2026-11-01", lastVisitAt: "2026-11-01", categories: [] });
    expect((await recomputeClient(db, PHONE, NOW)).changed).toBe(false);
  });
});

describe("alerts", () => {
  beforeEach(async () => {
    await visits(["2026-11-01"]);
  });
  const note = (over: Record<string, unknown> = {}) => ({
    text: "Needs a patch test before colour",
    authorUid: "stylist-uid",
    authorName: "Steve",
    createdAt: "2026-11-02T00:00:00.000Z",
    pinned: false,
    ...over,
  });

  it("an alert note reaches the client and the card the stylist reads; ordinary notes do not", async () => {
    await db.doc(`clients/${PHONE}/notes/n1`).set(note({ alert: true }));
    await db.doc(`clients/${PHONE}/notes/n2`).set(note({ text: "Likes tea", alert: false }));
    await recomputeClient(db, PHONE, NOW);
    expect((await client())!.alerts).toEqual([{ noteId: "n1", text: "Needs a patch test before colour" }]);
    expect(await card()).toMatchObject({ hasAlert: true, alerts: [{ noteId: "n1", text: "Needs a patch test before colour" }] });
    expect(JSON.stringify(await card())).not.toContain("Likes tea");
  });

  it("clearing the alert (or deleting the note) removes it from both", async () => {
    await db.doc(`clients/${PHONE}/notes/n1`).set(note({ alert: true }));
    await recomputeClient(db, PHONE, NOW);
    expect((await card())!.hasAlert).toBe(true);
    await db.doc(`clients/${PHONE}/notes/n1`).update({ alert: false });
    await recomputeClient(db, PHONE, NOW);
    expect(await client()).not.toHaveProperty("alerts");
    expect(await card()).not.toHaveProperty("alerts");
    expect(await card()).not.toHaveProperty("hasAlert");
    await db.doc(`clients/${PHONE}/notes/n1`).update({ alert: true });
    await recomputeClient(db, PHONE, NOW);
    await db.doc(`clients/${PHONE}/notes/n1`).delete();
    await recomputeClient(db, PHONE, NOW);
    expect(await card()).not.toHaveProperty("alerts");
  });

  it("survives a booking change and a recompute, and shows the newest alerts first (at most 5)", async () => {
    for (let i = 0; i < 7; i++) {
      await db.doc(`clients/${PHONE}/notes/n${i}`).set(note({ alert: true, text: `Alert ${i}`, createdAt: `2026-11-0${i + 1}T00:00:00.000Z` }));
    }
    await seedBooking(db, "w9", { bookingType: "walkin", customerPhone: PHONE, status: "completed", date: "2026-11-05" });
    await clientSyncCore(db, undefined, await bookingOf("w9"), "w9", NOW);
    const alerts = (await client())!.alerts as { text: string }[];
    expect(alerts.map((a) => a.text)).toEqual(["Alert 6", "Alert 5", "Alert 4", "Alert 3", "Alert 2"]);
    expect((await recomputeClient(db, PHONE, NOW)).changed).toBe(false);
  });
});

describe("the appointment note is copied into the client's history", () => {
  const noted = async (over: Record<string, unknown> = {}) => {
    await seedBooking(db, "w1", {
      bookingType: "walkin", customerPhone: PHONE, customerName: "Jo Citizen", status: "confirmed", date: "2026-12-10",
      staffNote: "Prefers the quiet chair", staffNoteBy: "Steve", staffNoteByUid: "stylist-uid", staffNoteAt: "2026-12-01T01:00:00.000Z",
      ...over,
    });
    await clientSyncCore(db, undefined, await bookingOf("w1"), "w1", NOW);
  };

  it("writes one note linked to the booking with its date, service and author", async () => {
    await noted();
    expect(await notesOf()).toEqual([
      expect.objectContaining({
        id: bookingNoteId("w1"), text: "Prefers the quiet chair", bookingId: "w1", bookingDate: "2026-12-10",
        serviceName: "Men's Cut", authorUid: "stylist-uid", authorName: "Steve", createdAt: "2026-12-01T01:00:00.000Z", pinned: false,
      }),
    ]);
  });

  it("is idempotent: saving and completing the booking again adds nothing and changes nothing", async () => {
    await noted();
    const before = await notesOf();
    await clientSyncCore(db, await bookingOf("w1"), await bookingOf("w1"), "w1", NOW);
    await db.doc("bookings/w1").update({ status: "completed" });
    await clientSyncCore(db, await bookingOf("w1"), await bookingOf("w1"), "w1", NOW);
    expect(await notesOf()).toEqual(before);
  });

  it("editing the booking note updates the same entry (no duplicate) and stamps the edit", async () => {
    await noted();
    const old = await bookingOf("w1");
    await db.doc("bookings/w1").update({ staffNote: "Prefers the quiet chair, no music", staffNoteAt: "2026-12-02T01:00:00.000Z" });
    await clientSyncCore(db, old, await bookingOf("w1"), "w1", NOW);
    const notes = await notesOf();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ text: "Prefers the quiet chair, no music", editedAt: "2026-12-02T01:00:00.000Z", createdAt: "2026-12-01T01:00:00.000Z" });
  });

  it("keeps a pin or alert staff put on the entry through a later edit", async () => {
    await noted();
    await db.doc(`clients/${PHONE}/notes/${bookingNoteId("w1")}`).update({ alert: true, pinned: true });
    const old = await bookingOf("w1");
    await db.doc("bookings/w1").update({ staffNote: "Updated", staffNoteAt: "2026-12-02T01:00:00.000Z" });
    await clientSyncCore(db, old, await bookingOf("w1"), "w1", NOW);
    expect((await notesOf())[0]).toMatchObject({ text: "Updated", alert: true, pinned: true });
  });

  it("clearing the note, or deleting the booking, removes the entry", async () => {
    await noted();
    const old = await bookingOf("w1");
    await db.doc("bookings/w1").update({ staffNote: "" });
    await clientSyncCore(db, old, await bookingOf("w1"), "w1", NOW);
    expect(await notesOf()).toEqual([]);
    await noted();
    const before = await bookingOf("w1");
    await db.doc("bookings/w1").delete();
    await clientSyncCore(db, before, undefined, "w1", NOW);
    expect(await notesOf()).toEqual([]);
  });

  it("a booking moved to another client moves its note with it", async () => {
    await noted();
    const old = await bookingOf("w1");
    await db.doc("bookings/w1").update({ clientId: "0400000002", customerPhone: "0400000002" });
    await clientSyncCore(db, old, await bookingOf("w1"), "w1", NOW);
    expect(await notesOf(PHONE)).toEqual([]);
    expect(await notesOf("0400000002")).toHaveLength(1);
  });

  it("never brings back a client that was deleted, merged or anonymised", async () => {
    await noted();
    await db.doc(`clients/${PHONE}/notes/${bookingNoteId("w1")}`).delete();
    await db.doc(`clients/${PHONE}`).delete();
    await syncBookingNote(db, PHONE, "w1", await bookingOf("w1"), NOW);
    expect(await notesOf()).toEqual([]);
    expect((await db.doc(`clients/${PHONE}`).get()).exists).toBe(false);
    await syncBookingNote(db, "deleted-0123456789abcdef", "w1", await bookingOf("w1"), NOW);
    expect((await db.collection("clients").get()).docs.map((d) => d.id)).not.toContain("deleted-0123456789abcdef");
  });

  it("a booking without a note costs nothing and makes no entry; a break has no client", async () => {
    await seedBooking(db, "w1", { bookingType: "walkin", customerPhone: PHONE, customerName: "Jo Citizen", status: "confirmed", date: "2026-12-10" });
    await clientSyncCore(db, undefined, await bookingOf("w1"), "w1", NOW);
    expect(await notesOf()).toEqual([]);
    await seedBooking(db, "b1", { bookingType: "break", customerPhone: "", staffNote: "not a client" });
    await clientSyncCore(db, undefined, await bookingOf("b1"), "b1", NOW);
    expect(await notesOf()).toEqual([]);
  });

  it("anonymising removes the staff note from the bookings and the notes with the client", async () => {
    await noted();
    await anonymiseClientCore(db, { clientId: PHONE }, actor, NOW);
    const b = await bookingOf("w1");
    for (const f of ["staffNote", "staffNoteBy", "staffNoteByUid", "staffNoteAt"]) expect(b).not.toHaveProperty(f);
    expect(JSON.stringify(b)).not.toContain("quiet chair");
    expect((await db.collection(`clients/${PHONE}/notes`).get()).size).toBe(0);
    expect((await db.doc(`clients/${PHONE}`).get()).exists).toBe(false);
  });

  it("the privacy export includes the birthday, badges, alerts and the appointment notes", async () => {
    await noted();
    await db.doc(`clients/${PHONE}`).update({ birthday: "03-12" });
    await db.doc(`clients/${PHONE}/notes/al`).set({ text: "Allergy alert", authorUid: "u", authorName: "A", createdAt: "2026-12-01T00:00:00.000Z", pinned: false, alert: true });
    await recomputeClient(db, PHONE, NOW);
    const out = (await exportClientDataCore(db, { clientId: PHONE }, actor, NOW)) as {
      client: Record<string, unknown>;
      notes: { id: string }[];
    };
    expect(out.client).toMatchObject({ birthday: "03-12", alerts: [{ noteId: "al", text: "Allergy alert" }] });
    expect(out.client).toHaveProperty("categories");
    expect(out.notes.map((n) => n.id).sort()).toEqual(["al", bookingNoteId("w1")].sort());
  });
});

describe("the heart: a customer who says \"this stylist only\"", () => {
  it("a named stylist alone is a choice, not a heart", async () => {
    const r = await createBookingRequestCore(db, request({ customerPhone: PHONE, stylistId: "steve" }), { now: NOW });
    expect(await bookingOf(r.bookingId)).not.toHaveProperty("requestedStylist");
  });

  it("a named stylist plus stylistOnly puts the heart on the booking", async () => {
    const r = await createBookingRequestCore(db, request({ customerPhone: PHONE, stylistId: "steve", stylistOnly: true }), { now: NOW });
    expect(await bookingOf(r.bookingId)).toMatchObject({ requestedStylist: true });
  });

  it("stylistOnly means nothing for 'any available' or when it is not exactly true", async () => {
    const any = await createBookingRequestCore(db, request({ customerPhone: "0400000002", stylistId: "any", stylistOnly: true }), { now: NOW });
    expect(await bookingOf(any.bookingId)).not.toHaveProperty("requestedStylist");
    expect(await bookingOf(any.bookingId)).toMatchObject({ assignedAutomatically: true });
    const loose = await createBookingRequestCore(db, request({ customerPhone: "0400000003", stylistId: "yuto", stylistOnly: "true" }), { now: NOW });
    expect(await bookingOf(loose.bookingId)).not.toHaveProperty("requestedStylist");
  });

  it("is not copied into the public slotBlocks projection", async () => {
    const r = await createBookingRequestCore(db, request({ customerPhone: PHONE, stylistId: "steve", stylistOnly: true }), { now: NOW });
    const block = (await db.doc(`slotBlocks/${r.bookingId}`).get()).data()!;
    expect(JSON.stringify(block)).not.toMatch(/requestedStylist|stylistOnly|staffNote|alert/);
  });
});
