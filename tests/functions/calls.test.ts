// tests/functions/calls.test.ts
// Call-back requests (DEC-079, DEC-080): which requests need a call, what the client may
// change with their token, one person claiming a call, the outcomes, and approval waiting
// for the call. Emulator-backed: `npm run test:functions`.
import { beforeEach, describe, expect, it } from "vitest";
import {
  approveBookingCore,
  cancelBookingCore,
  createBookingRequestCore,
  type OwnerContext,
} from "../../functions/src/bookingCommands";
import {
  callSyncCore,
  claimCallCore,
  recordCallOutcomeCore,
  saveCallPreferenceCore,
  type StaffContext,
} from "../../functions/src/calls";
import { CommandError } from "../../functions/src/commandErrors";
import { adminDb, resetEmulators } from "./adminEnv";
import { FRIDAY, NOW, at, request, seedSalon } from "./fixtures";

const db = adminDb();
const owner: OwnerContext = { now: NOW, actorUid: "owner-uid", actorRole: "owner" };
const manager: OwnerContext = { now: NOW, actorUid: "yuto-uid", actorRole: "stylist" };
const yuto: StaffContext = { now: NOW, uid: "yuto-uid", role: "stylist", name: "Yuto" };
const elly: StaffContext = { now: NOW, uid: "elly-uid", role: "stylist", name: "Elly" };

const bookingOf = async (id: string) => (await db.doc(`bookings/${id}`).get()).data()!;
const callOf = async (id: string) => (await db.doc(`calls/${id}`).get()).data();
const codeOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
  } catch (err) {
    expect(err).toBeInstanceOf(CommandError);
    return (err as CommandError).code;
  }
  throw new Error("expected a refusal");
};

/** A request for a service the owner has marked as always needing a call. */
const bookWithCall = async () => {
  const r = await createBookingRequestCore(db, request({ serviceIds: ["ladies-cut"], date: FRIDAY }), { now: NOW });
  return { id: r.bookingId, token: r.call?.token as string };
};

beforeEach(async () => {
  await resetEmulators();
  await seedSalon(db);
  await db.doc("salonSettings/callSettings").set({ triggerServiceIds: ["ladies-cut"] });
});

describe("which requests need a call", () => {
  it("a marked service is held, not confirmed, with a call to make as soon as possible", async () => {
    await db.doc("services/ladies-cut").update({ requiresApproval: false });
    const { id, token } = await bookWithCall();
    expect(token).toBeTruthy();
    expect(await bookingOf(id)).toMatchObject({ status: "pending", callStatus: "needed" });
    expect(await callOf(id)).toMatchObject({
      status: "waiting",
      preference: { key: "asap" },
      preferenceDefaulted: true,
      attempts: 0,
      services: "Ladies Cut",
    });
    // NOW is 09:00 on a Tuesday: the salon opens at 10:00
    expect((await callOf(id))?.callByAt).toBe(new Date(at("2026-12-01", "10:15")).toISOString());
  });

  it("any other request has no call and no token", async () => {
    const r = await createBookingRequestCore(db, request(), { now: NOW });
    expect(r.call).toBeUndefined();
    expect(await callOf(r.bookingId)).toBeUndefined();
  });
});

describe("a colour client who already said when to ring", () => {
  it("is filed for that part of the day, not as 'did not choose'", async () => {
    await db.doc("services/colour").update({ category: "colour", requiresConsultation: true });
    const consultation = {
      treatedBefore: "no", treatments: ["none"], dyeReaction: "no", patchTest: "yes", desiredColour: "Caramel", callTime: "afternoon",
    };
    const r = await createBookingRequestCore(db, request({ serviceIds: ["colour"], date: FRIDAY, consultation }), { now: NOW });
    expect(await callOf(r.bookingId)).toMatchObject({
      preference: { key: "window", date: "2026-12-01", window: "afternoon" },
      preferenceDefaulted: false,
      callByAt: new Date(at("2026-12-01", "16:00")).toISOString(),
    });
  });
});

describe("saveCallPreference", () => {
  const choice = { key: "window", date: FRIDAY, window: "afternoon" };

  it("records the chosen time and note", async () => {
    const { id, token } = await bookWithCall();
    await saveCallPreferenceCore(db, { bookingId: id, token, preference: choice, note: " Text first " }, { now: NOW });
    expect(await callOf(id)).toMatchObject({
      preference: choice,
      preferenceDefaulted: false,
      note: "Text first",
      callByAt: new Date(at(FRIDAY, "16:00")).toISOString(),
    });
  });

  it("refuses a wrong token and an expired one", async () => {
    const { id, token } = await bookWithCall();
    const body = { bookingId: id, token, preference: choice };
    expect(await codeOf(saveCallPreferenceCore(db, { ...body, token: "guess" }, { now: NOW }))).toBe("not-found");
    expect(await codeOf(saveCallPreferenceCore(db, body, { now: NOW + 61 * 60_000 }))).toBe("precondition");
    expect((await callOf(id))?.preferenceDefaulted).toBe(true);
  });
});

describe("claiming and recording a call", () => {
  it("lets one person take it, and give it back", async () => {
    const { id } = await bookWithCall();
    await claimCallCore(db, { bookingId: id }, yuto);
    expect(await codeOf(claimCallCore(db, { bookingId: id }, elly))).toBe("precondition");
    expect(await codeOf(claimCallCore(db, { bookingId: id, release: true }, elly))).toBe("precondition");
    expect(await codeOf(recordCallOutcomeCore(db, { bookingId: id, outcome: "confirmed" }, elly))).toBe("precondition");
    await claimCallCore(db, { bookingId: id, release: true }, yuto);
    expect(await callOf(id)).toMatchObject({ status: "waiting" });
    expect((await callOf(id))?.claimedBy).toBeUndefined();
  });

  it("two tries without an answer leave it unreachable, and the booking still waiting", async () => {
    const { id } = await bookWithCall();
    await recordCallOutcomeCore(db, { bookingId: id, outcome: "no_answer" }, yuto);
    expect(await callOf(id)).toMatchObject({ status: "waiting", attempts: 1 });
    await recordCallOutcomeCore(db, { bookingId: id, outcome: "no_answer" }, elly);
    expect(await callOf(id)).toMatchObject({ status: "unreachable", attempts: 2 });
    expect((await bookingOf(id)).callStatus).toBe("needed");
  });

  it("a confirmed call is written to the booking's history and lets it be approved", async () => {
    const { id } = await bookWithCall();
    expect(await codeOf(approveBookingCore(db, { bookingId: id }, owner))).toBe("precondition");
    await recordCallOutcomeCore(db, { bookingId: id, outcome: "confirmed", note: "All good" }, yuto);
    expect((await bookingOf(id)).callStatus).toBe("done");
    expect((await bookingOf(id)).history.at(-1).label).toContain("Called, confirmed (Yuto");
    await approveBookingCore(db, { bookingId: id }, manager);
    expect((await bookingOf(id)).status).toBe("confirmed");
  });
});

describe("approving without the call", () => {
  it("is for the owner only", async () => {
    const { id } = await bookWithCall();
    const override = { bookingId: id, overrideCall: true };
    expect(await codeOf(approveBookingCore(db, override, manager))).toBe("precondition");
    await approveBookingCore(db, override, owner);
    expect(await bookingOf(id)).toMatchObject({ status: "confirmed", callStatus: "skipped" });
    await callSyncCore(db, id, await bookingOf(id));
    expect((await callOf(id))?.status).toBe("closed");
  });
});

describe("callSync", () => {
  it("closes the call when the booking is cancelled, and reopens it if it comes back", async () => {
    const { id } = await bookWithCall();
    await cancelBookingCore(db, { bookingId: id }, owner);
    await callSyncCore(db, id, await bookingOf(id));
    expect((await callOf(id))?.status).toBe("closed");
    await callSyncCore(db, id, { ...(await bookingOf(id)), status: "pending" });
    expect((await callOf(id))?.status).toBe("waiting");
  });
});
