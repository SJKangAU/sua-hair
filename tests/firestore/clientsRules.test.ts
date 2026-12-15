// tests/firestore/clientsRules.test.ts
// The permission matrix for the clients collections (DEC-044 to DEC-049): clients
// (owner only: spend, blocked reason, email), clientCards (a stylist reads only
// their own clients' cards), notes (authored; the author edits or deletes their own, the owner
// moderates any; alerts and appointment notes, DEC-084), the audit trail (owner, write-once) and the backfill ledger.
// Owner / stylist / other stylist / unprovisioned / anonymous. `npm run test:rules`.
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import firebase from "firebase/compat/app";
import "firebase/compat/firestore";
import {
  OWNER_UID,
  STYLIST_UID,
  createTestEnv,
  ownerCtx,
  stylistCtx,
  unprovisionedCtx,
  validPublicBooking,
} from "./testEnv";

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await createTestEnv();
});
afterAll(async () => {
  await env.cleanup();
});

const owner = () => ownerCtx(env).firestore();
const stylist = () => stylistCtx(env).firestore(); // stylist-1
const otherStylist = () => stylistCtx(env, "stylist-2", "other-stylist-uid").firestore();
const nobody = () => unprovisionedCtx(env).firestore();
const anon = () => env.unauthenticatedContext().firestore();

const MINE = "0400000001"; // a client of stylist-1
const THEIRS = "0400000002"; // a client of stylist-2 only

const clientDoc = (id: string, stylistIds: string[]) => ({
  phone: id,
  name: "Test Client",
  nameLower: "test client",
  searchTokens: ["test", "client"],
  aliases: [],
  tags: [],
  blocked: true,
  blockReason: "Private reason",
  email: "test.client@example.test",
  source: "online",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  totalVisits: 5,
  totalSpend: 450,
  stylistIds,
});

const note = (uid = STYLIST_UID, over: Record<string, unknown> = {}) => ({
  text: "Prefers mornings",
  authorUid: uid,
  authorName: "Steve",
  createdAt: "2026-10-01T00:00:00.000Z",
  pinned: false,
  ...over,
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`clients/${MINE}`).set(clientDoc(MINE, ["stylist-1", "stylist-3"]));
    await db.doc(`clients/${THEIRS}`).set(clientDoc(THEIRS, ["stylist-2"]));
    for (const [id, ids] of [[MINE, ["stylist-1", "stylist-3"]], [THEIRS, ["stylist-2"]]] as const) {
      await db.doc(`clientCards/${id}`).set({
        id, phone: id, name: "Test Client", nameLower: "test client", searchTokens: ["test", "client"],
        stylistIds: ids, blocked: true, tags: [],
      });
    }
    await db.doc(`clients/${MINE}/notes/by-stylist`).set(note(STYLIST_UID));
    await db.doc(`clients/${MINE}/notes/by-owner`).set(note(OWNER_UID, { authorName: "Owner" }));
    await db.doc(`clients/${THEIRS}/notes/n`).set(note("other-stylist-uid"));
    await db.doc(`clients/${MINE}/audit/a1`).set({ action: "block", byUid: OWNER_UID, byName: "Owner", at: "2026-10-01T00:00:00.000Z" });
    await db.doc("clientBackfills/b1").set({ status: "complete" });
    await db.doc("clientBackfills/b1/chunks/00000").set({ created: [MINE] });
    await db.doc("bookings/own").set(validPublicBooking({ status: "confirmed", clientId: MINE }));
  });
});

describe("clients: owner only (spend, the blocked reason and the email live here)", () => {
  it("the owner can read, list, create, update and delete", async () => {
    const db = owner();
    await assertSucceeds(db.doc(`clients/${MINE}`).get());
    await assertSucceeds(db.collection("clients").limit(5).get());
    await assertSucceeds(db.collection("clients").orderBy("nameLower").limit(5).get());
    await assertSucceeds(db.doc("clients/0400000009").set(clientDoc("0400000009", [])));
    await assertSucceeds(db.doc(`clients/${MINE}`).update({ tags: ["vip"], blocked: false }));
    await assertSucceeds(db.doc(`clients/${THEIRS}`).delete());
  });

  for (const [who, get] of [
    ["a stylist (even for their own client)", stylist],
    ["another stylist", otherStylist],
    ["an unprovisioned account", nobody],
    ["an anonymous visitor", anon],
  ] as const) {
    it(`${who} cannot read, list or write a client`, async () => {
      const db = get();
      await assertFails(db.doc(`clients/${MINE}`).get());
      await assertFails(db.collection("clients").limit(5).get());
      await assertFails(db.collection("clients").where("stylistIds", "array-contains", "stylist-1").get());
      await assertFails(db.doc("clients/0400000009").set(clientDoc("0400000009", [])));
      await assertFails(db.doc(`clients/${MINE}`).update({ blocked: false }));
      await assertFails(db.doc(`clients/${MINE}`).delete());
    });
  }
});

describe("clientCards: a stylist reads only their own clients, and a card holds no spend", () => {
  it("the owner reads and writes cards", async () => {
    await assertSucceeds(owner().doc(`clientCards/${THEIRS}`).get());
    await assertSucceeds(owner().collection("clientCards").limit(5).get());
    await assertSucceeds(owner().doc(`clientCards/${MINE}`).update({ name: "Changed" }));
  });

  it("a stylist can get and search the cards of clients who have booked with them", async () => {
    const db = stylist();
    await assertSucceeds(db.doc(`clientCards/${MINE}`).get());
    await assertSucceeds(db.collection("clientCards").where("stylistIds", "array-contains", "stylist-1").limit(25).get());
    await assertSucceeds(
      db.collection("clientCards").where("stylistIds", "array-contains", "stylist-1")
        .where("nameLower", ">=", "te").where("nameLower", "<", "te").orderBy("nameLower").limit(25).get(),
    );
  });

  it("a stylist cannot read another stylist's client, list everyone, or search with someone else's id", async () => {
    const db = stylist();
    await assertFails(db.doc(`clientCards/${THEIRS}`).get());
    await assertFails(db.collection("clientCards").limit(5).get());
    await assertFails(db.collection("clientCards").where("stylistIds", "array-contains", "stylist-2").get());
    await assertFails(otherStylist().doc(`clientCards/${MINE}`).get());
  });

  it("a stylist cannot write or delete a card", async () => {
    const db = stylist();
    await assertFails(db.doc(`clientCards/${MINE}`).update({ name: "Changed" }));
    await assertFails(db.doc(`clientCards/${MINE}`).delete());
    await assertFails(db.doc("clientCards/0400000009").set({ phone: "0400000009", stylistIds: ["stylist-1"] }));
  });

  it("the card a stylist can read has no spend, email or blocked reason (the document is not readable at all)", async () => {
    const snap = await assertSucceeds(stylist().doc(`clientCards/${MINE}`).get());
    const data = JSON.stringify(snap.data());
    for (const secret of ["Private reason", "450", "example.test", "totalSpend"]) {
      if (data.includes(secret)) throw new Error(`the card exposes ${secret}`);
    }
  });

  it("an unprovisioned account and an anonymous visitor read nothing", async () => {
    for (const db of [nobody(), anon()]) {
      await assertFails(db.doc(`clientCards/${MINE}`).get());
      await assertFails(db.collection("clientCards").limit(5).get());
      await assertFails(db.doc(`clientCards/${MINE}`).update({ name: "x" }));
    }
  });
});

describe("notes: authored, edited by their author, moderated by the owner", () => {
  it("the owner reads any client's notes and can add, pin and delete any", async () => {
    const db = owner();
    await assertSucceeds(db.collection(`clients/${THEIRS}/notes`).get());
    await assertSucceeds(db.doc(`clients/${MINE}/notes/new`).set(note(OWNER_UID, { authorName: "Owner" })));
    await assertSucceeds(db.doc(`clients/${MINE}/notes/by-stylist`).update({ pinned: true }));
    await assertSucceeds(db.doc(`clients/${MINE}/notes/by-stylist`).delete());
  });

  it("a stylist reads and adds notes on their own client, with their own uid as the author", async () => {
    const db = stylist();
    await assertSucceeds(db.collection(`clients/${MINE}/notes`).get());
    await assertSucceeds(db.doc(`clients/${MINE}/notes/n2`).set(note(STYLIST_UID)));
  });

  it("a stylist cannot add a note in someone else's name, or a malformed one", async () => {
    const db = stylist();
    await assertFails(db.doc(`clients/${MINE}/notes/x1`).set(note(OWNER_UID)));
    await assertFails(db.doc(`clients/${MINE}/notes/x2`).set(note(STYLIST_UID, { text: "" })));
    await assertFails(db.doc(`clients/${MINE}/notes/x3`).set(note(STYLIST_UID, { text: "x".repeat(2001) })));
    await assertFails(db.doc(`clients/${MINE}/notes/x4`).set({ ...note(STYLIST_UID), extra: 1 }));
    await assertFails(db.doc(`clients/${MINE}/notes/x5`).set(note(STYLIST_UID, { pinned: "yes" })));
  });

  it("a stylist cannot read or add notes on another stylist's client", async () => {
    const db = stylist();
    await assertFails(db.collection(`clients/${THEIRS}/notes`).get());
    await assertFails(db.doc(`clients/${THEIRS}/notes/n`).get());
    await assertFails(db.doc(`clients/${THEIRS}/notes/y`).set(note(STYLIST_UID)));
  });

  it("a stylist edits, pins and deletes only their own notes, never anyone else's", async () => {
    const db = stylist();
    await assertSucceeds(db.doc(`clients/${MINE}/notes/by-stylist`).update({ pinned: true }));
    await assertSucceeds(
      db.doc(`clients/${MINE}/notes/by-stylist`).update({ text: "rewritten", editedAt: "2026-10-02T00:00:00.000Z" }),
    );
    await assertFails(db.doc(`clients/${MINE}/notes/by-owner`).update({ text: "rewritten", editedAt: "2026-10-02T00:00:00.000Z" }));
    await assertFails(db.doc(`clients/${MINE}/notes/by-owner`).update({ pinned: true }));
    await assertFails(db.doc(`clients/${MINE}/notes/by-owner`).delete());
    await assertSucceeds(db.doc(`clients/${MINE}/notes/by-stylist`).delete());
  });

  it("the author, the date and the booking link of a note can never change, and an edit must say when", async () => {
    for (const db of [stylist(), owner()]) {
      const ref = db.doc(`clients/${MINE}/notes/by-stylist`);
      await assertFails(ref.update({ authorUid: OWNER_UID }));
      await assertFails(ref.update({ authorName: "Someone else" }));
      await assertFails(ref.update({ createdAt: "2020-01-01T00:00:00.000Z" }));
      await assertFails(ref.update({ bookingId: "b1" }));
      await assertFails(ref.update({ text: "rewritten" })); // no editedAt
      await assertFails(ref.update({ text: "", editedAt: "2026-10-02T00:00:00.000Z" }));
      await assertFails(ref.update({ text: "x".repeat(2001), editedAt: "2026-10-02T00:00:00.000Z" }));
    }
  });

  it("the owner moderates: edits and deletes any note", async () => {
    const db = owner();
    await assertSucceeds(
      db.doc(`clients/${MINE}/notes/by-stylist`).update({ text: "moderated", editedAt: "2026-10-02T00:00:00.000Z" }),
    );
    await assertSucceeds(db.doc(`clients/${MINE}/notes/by-stylist`).delete());
  });

  it("a note can be an alert: set when written, then marked or cleared by its author or the owner", async () => {
    const db = stylist();
    await assertSucceeds(db.doc(`clients/${MINE}/notes/al`).set(note(STYLIST_UID, { alert: true })));
    await assertFails(db.doc(`clients/${MINE}/notes/al2`).set(note(STYLIST_UID, { alert: "yes" })));
    await assertSucceeds(db.doc(`clients/${MINE}/notes/by-stylist`).update({ alert: true }));
    await assertSucceeds(db.doc(`clients/${MINE}/notes/by-stylist`).update({ alert: false }));
    await assertFails(db.doc(`clients/${MINE}/notes/by-owner`).update({ alert: true })); // not theirs
    await assertSucceeds(owner().doc(`clients/${MINE}/notes/by-stylist`).update({ alert: true }));
    await assertFails(stylist().doc(`clients/${THEIRS}/notes/n`).update({ alert: true })); // not their client
  });

  it("an appointment note (copied by the server) cannot be created from a browser, and its text is edited on the booking", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`clients/${MINE}/notes/booking-b1`).set(
        note(STYLIST_UID, { bookingId: "b1", bookingDate: "2026-10-01", serviceName: "Cut" }),
      );
    });
    await assertFails(stylist().doc(`clients/${MINE}/notes/booking-b2`).set(note(STYLIST_UID, { bookingId: "b2" })));
    await assertFails(owner().doc(`clients/${MINE}/notes/booking-b2`).set(note(OWNER_UID, { bookingId: "b2" })));
    const mine = stylist().doc(`clients/${MINE}/notes/booking-b1`);
    await assertFails(mine.update({ text: "rewritten", editedAt: "2026-10-02T00:00:00.000Z" }));
    await assertSucceeds(mine.update({ alert: true })); // an appointment note can still be marked as an alert
    await assertSucceeds(mine.update({ pinned: true }));
    await assertFails(mine.delete()); // cleared on the booking instead
    await assertSucceeds(owner().doc(`clients/${MINE}/notes/booking-b1`).delete()); // the owner may remove it
  });

  it("an unprovisioned account and an anonymous visitor cannot read or write notes, alerts included", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`clients/${MINE}/notes/al`).set(note(STYLIST_UID, { alert: true }));
    });
    for (const db of [nobody(), anon()]) {
      await assertFails(db.collection(`clients/${MINE}/notes`).get());
      await assertFails(db.doc(`clients/${MINE}/notes/al`).get());
      await assertFails(db.collection(`clients/${MINE}/notes`).where("alert", "==", true).get());
      await assertFails(db.doc(`clients/${MINE}/notes/z`).set(note("nobody-uid")));
      await assertFails(db.doc(`clients/${MINE}/notes/al`).update({ alert: false }));
      await assertFails(db.doc(`clients/${MINE}/notes/al`).delete());
    }
  });
});

describe("DEC-083 / 065 / 066: the new private fields (birthday, badges, alerts, thresholds, staff note, heart)", () => {
  const withNew = async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await db.doc(`clients/${MINE}`).update({
        birthday: "03-12",
        categories: ["loyal", "highSpender"],
        alerts: [{ noteId: "al", text: "Needs a patch test first" }],
        firstVisitAt: "2025-01-01",
        lastVisitAt: "2026-10-01",
      });
      await db.doc(`clientCards/${MINE}`).update({
        categories: ["loyal"],
        alerts: [{ noteId: "al", text: "Needs a patch test first" }],
        hasAlert: true,
      });
      await db.doc(`clientCards/${THEIRS}`).update({ alerts: [{ noteId: "x", text: "Other stylist's alert" }], hasAlert: true });
      await db.doc("privateSettings/clientCategories").set({
        loyalVisits: 5, loyalMonths: 12, lapsedDays: 120, lapsedMinVisits: 2, highSpendAmount: 1000, highSpendMonths: 12,
      });
      await db.doc("bookings/own").update({ requestedStylist: true, staffNote: "Likes a quiet chair" });
    });
  };

  it("birthday, badges (High spender included), dates and alerts on the client are owner-only", async () => {
    await withNew();
    await assertSucceeds(owner().doc(`clients/${MINE}`).get());
    for (const db of [stylist(), otherStylist(), nobody(), anon()]) {
      await assertFails(db.doc(`clients/${MINE}`).get());
      await assertFails(db.collection("clients").where("categories", "array-contains", "highSpender").get());
      await assertFails(db.collection("clients").where("birthday", "==", "03-12").get());
      await assertFails(db.doc(`clients/${MINE}`).update({ birthday: "01-01" }));
      await assertFails(db.doc(`clients/${MINE}`).update({ categories: ["loyal"] }));
    }
    await assertSucceeds(owner().doc(`clients/${MINE}`).update({ birthday: "01-01" }));
  });

  it("a stylist reads the Loyal / Lapsed badges and alerts of their own client's card, never another stylist's", async () => {
    await withNew();
    const own = await assertSucceeds(stylist().doc(`clientCards/${MINE}`).get());
    if (JSON.stringify(own.data()).includes("highSpender")) throw new Error("the card carries High spender");
    await assertFails(stylist().doc(`clientCards/${THEIRS}`).get());
    // the shared alert directory: a stylist's query pinned to their own clients works, an open one does not
    await assertSucceeds(
      stylist().collection("clientCards").where("stylistIds", "array-contains", "stylist-1").where("hasAlert", "==", true).get(),
    );
    await assertFails(stylist().collection("clientCards").where("hasAlert", "==", true).get());
    await assertSucceeds(owner().collection("clientCards").where("hasAlert", "==", true).get());
  });

  it("a stylist cannot write alerts, badges or the flag onto a card", async () => {
    await withNew();
    await assertFails(stylist().doc(`clientCards/${MINE}`).update({ alerts: [], hasAlert: false }));
    await assertFails(stylist().doc(`clientCards/${MINE}`).update({ categories: ["loyal", "lapsed"] }));
  });

  it("the public and unprovisioned accounts read no card, alert or badge", async () => {
    await withNew();
    for (const db of [nobody(), anon()]) {
      await assertFails(db.doc(`clientCards/${MINE}`).get());
      await assertFails(db.collection("clientCards").where("hasAlert", "==", true).get());
      await assertFails(db.collection("clientCards").get());
    }
  });

  it("the badge thresholds are owner-only to read, and the owner can only save sensible numbers", async () => {
    await withNew();
    const doc = (db: ReturnType<typeof owner>) => db.doc("privateSettings/clientCategories");
    await assertSucceeds(doc(owner()).get());
    for (const db of [stylist(), otherStylist(), nobody(), anon()]) {
      await assertFails(doc(db).get());
      await assertFails(doc(db).set({ loyalVisits: 1, loyalMonths: 1, lapsedDays: 7, lapsedMinVisits: 1, highSpendAmount: 1, highSpendMonths: 1 }));
    }
    const ok = { loyalVisits: 4, loyalMonths: 6, lapsedDays: 90, lapsedMinVisits: 2, highSpendAmount: 1500.5, highSpendMonths: 12 };
    await assertSucceeds(doc(owner()).set(ok));
    for (const bad of [
      { ...ok, loyalVisits: 0 },
      { ...ok, loyalMonths: 61 },
      { ...ok, lapsedDays: 6 },
      { ...ok, lapsedMinVisits: 1.5 },
      { ...ok, highSpendAmount: 0 },
      { ...ok, highSpendAmount: "1000" },
      { ...ok, extra: 1 },
    ]) {
      await assertFails(doc(owner()).set(bad));
    }
    const { highSpendMonths: dropped, ...missing } = ok;
    void dropped;
    await assertFails(doc(owner()).set(missing));
  });

  it("the staff note on a booking: a stylist signs it with their own uid, on their own booking only", async () => {
    await withNew();
    const own = stylist().doc("bookings/own");
    const signed = { staffNote: "Patch test done", staffNoteBy: "Steve", staffNoteByUid: STYLIST_UID, staffNoteAt: "2026-10-02T00:00:00.000Z" };
    await assertSucceeds(own.update(signed));
    await assertFails(own.update({ ...signed, staffNoteByUid: OWNER_UID })); // not in someone else's name
    await assertFails(own.update({ staffNote: "unsigned edit" })); // the writer is stamped with it, and a new time
    await assertSucceeds(own.update({ staffNote: "Reworded", staffNoteAt: "2026-10-03T00:00:00.000Z" }));
    // a stylist cannot reword the owner's note under the owner's name or their own old stamp
    await owner().doc("bookings/own").update({ staffNote: "Owner's note", staffNoteBy: "Owner", staffNoteByUid: OWNER_UID, staffNoteAt: "2026-10-04T00:00:00.000Z" });
    await assertFails(own.update({ staffNote: "Rewritten by a stylist" }));
    await assertFails(own.update({ staffNote: "Rewritten by a stylist", staffNoteAt: "2026-10-05T00:00:00.000Z" })); // still the owner's uid
    await assertSucceeds(
      own.update({ staffNote: "Mine now", staffNoteBy: "Steve", staffNoteByUid: STYLIST_UID, staffNoteAt: "2026-10-05T00:00:00.000Z" }),
    );
    // clearing the note removes the signature with it
    const gone = firebase.firestore.FieldValue.delete();
    await assertSucceeds(own.update({ staffNote: gone, staffNoteBy: gone, staffNoteByUid: gone, staffNoteAt: gone }));
    await assertFails(otherStylist().doc("bookings/own").update(signed)); // not their booking
    await assertSucceeds(
      owner().doc("bookings/own").update({ staffNote: "Owner edit", staffNoteBy: "Owner", staffNoteByUid: OWNER_UID, staffNoteAt: "2026-10-02T00:00:00.000Z" }),
    );
  });

  it("the heart: only the owner sets or clears it; a stylist cannot, and the public cannot read it", async () => {
    await withNew();
    await assertFails(stylist().doc("bookings/own").update({ requestedStylist: false }));
    await assertFails(stylist().doc("bookings/own").update({ requestedStylist: false, flagged: true }));
    await assertSucceeds(owner().doc("bookings/own").update({ requestedStylist: false }));
    for (const db of [nobody(), anon()]) {
      await assertFails(db.doc("bookings/own").get());
      await assertFails(db.collection("bookings").where("requestedStylist", "==", true).get());
    }
  });

  it("slotBlocks (public) carry no staff note, heart, alert or birthday", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("slotBlocks/own").set({
        stylistId: "stylist-1", date: "2026-08-01", time: "10:00 AM", activeTime: 45, totalTime: 75, restTime: 30, status: "confirmed",
      });
    });
    const snap = await assertSucceeds(anon().doc("slotBlocks/own").get());
    const text = JSON.stringify(snap.data());
    for (const word of ["staffNote", "requestedStylist", "alert", "birthday"]) {
      if (text.includes(word)) throw new Error(`slotBlocks exposes ${word}`);
    }
  });
});

describe("audit trail and the build-the-client-list ledger", () => {
  it("the owner reads the audit and adds an entry as themselves; nobody edits or deletes one", async () => {
    const db = owner();
    await assertSucceeds(db.collection(`clients/${MINE}/audit`).get());
    await assertSucceeds(db.doc(`clients/${MINE}/audit/a2`).set({ action: "unblock", byUid: OWNER_UID, byName: "Owner", at: "2026-10-02T00:00:00.000Z" }));
    await assertFails(db.doc(`clients/${MINE}/audit/a3`).set({ action: "unblock", byUid: "someone-else", byName: "Owner", at: "x" }));
    await assertFails(db.doc(`clients/${MINE}/audit/a1`).update({ action: "edit" }));
    await assertFails(db.doc(`clients/${MINE}/audit/a1`).delete());
  });

  it("stylists, unprovisioned accounts and the public cannot read or write the audit", async () => {
    for (const db of [stylist(), otherStylist(), nobody(), anon()]) {
      await assertFails(db.collection(`clients/${MINE}/audit`).get());
      await assertFails(db.doc(`clients/${MINE}/audit/a9`).set({ action: "edit", byUid: "x", byName: "x", at: "x" }));
    }
  });

  it("the ledger is readable by the owner only and writable by nobody from a browser", async () => {
    await assertSucceeds(owner().doc("clientBackfills/b1").get());
    await assertSucceeds(owner().collection("clientBackfills/b1/chunks").get());
    await assertFails(owner().doc("clientBackfills/b2").set({ status: "x" }));
    await assertFails(owner().doc("clientBackfills/b1").delete());
    for (const db of [stylist(), nobody(), anon()]) {
      await assertFails(db.doc("clientBackfills/b1").get());
      await assertFails(db.collection("clientBackfills/b1/chunks").get());
    }
  });
});

describe("a stylist sees their own history with a client and nothing of other stylists'", () => {
  it("their own bookings for the client are readable by clientId + stylistId", async () => {
    await assertSucceeds(
      stylist().collection("bookings").where("clientId", "==", MINE).where("stylistId", "==", "stylist-1").get(),
    );
  });

  it("the whole of a client's history across stylists is not readable by a stylist", async () => {
    await assertFails(stylist().collection("bookings").where("clientId", "==", MINE).get());
    await assertFails(
      stylist().collection("bookings").where("clientId", "==", MINE).where("stylistId", "==", "stylist-2").get(),
    );
  });

  it("the owner reads a client's whole history", async () => {
    await assertSucceeds(owner().collection("bookings").where("clientId", "==", MINE).orderBy("date", "desc").get());
  });
});
