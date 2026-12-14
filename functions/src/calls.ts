// functions/src/calls.ts
// The call-back request (Phase B). calls/{bookingId} is what staff see and work from: any
// signed-in staff member may read it (firestore.rules), so anyone can take a call without
// being able to read everyone's bookings. Only these functions write it.

import { FieldValue, type Firestore } from "firebase-admin/firestore";
import {
  CALL_TOKEN_MINUTES,
  MAX_CALL_ATTEMPTS,
  MAX_CALL_NOTE,
  callByInstant,
  callSettingsFrom,
  firstDayFor,
  parseCallPreference,
  preferenceLabel,
  windowForCallTime,
  type CallOutcome,
  type CallPreference,
  type CallRecord,
} from "../../src/lib/calls";
import type { Booking, SalonSettings } from "../../src/types";
import { CommandError } from "./commandErrors";
import { runTx } from "./tx";

const iso = (ms: number): string => new Date(ms).toISOString();
const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

const record = (raw: unknown): Record<string, unknown> =>
  typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};

const bookingIdOf = (raw: unknown): string => {
  const id = record(raw).bookingId;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new CommandError("invalid", "Which booking?");
  return id;
};

const noteOf = (v: unknown): string => (typeof v === "string" ? v.trim().slice(0, MAX_CALL_NOTE) : "");

const hairLineOf = (b: Omit<Booking, "id">): string =>
  (b.hair?.sections ?? [])
    .flatMap((s) => s.items.flatMap((i) => i.answers.map((a) => a.label)))
    .join(" · ");

/** The call made with a request: as soon as possible until the client says otherwise. */
export const newCallDoc = (
  b: Omit<Booking, "id">,
  targetMinutes: number,
  settings: SalonSettings | undefined,
  now: number,
): Omit<CallRecord, "id"> => {
  const hairLine = hairLineOf(b);
  // a colour client has already said when in the colour questions
  const window = windowForCallTime(b.consultation?.callTime);
  const date = window ? firstDayFor(window, now, settings) : undefined;
  const preference: CallPreference = window && date ? { key: "window", date, window } : { key: "asap" };
  return {
    status: "waiting",
    customerName: b.customerName,
    customerPhone: b.customerPhone,
    services: b.serviceName,
    ...(hairLine ? { hairLine } : {}),
    date: b.date,
    time: b.time,
    stylistName: b.stylistName,
    preference,
    preferenceDefaulted: b.consultation?.callTime === undefined,
    callByAt: iso(callByInstant(preference, now, targetMinutes, settings) ?? now + targetMinutes * 60_000),
    createdAt: iso(now),
    attempts: 0,
  };
};

const loadSalon = async (db: Firestore): Promise<SalonSettings | undefined> => {
  const data = (await db.doc("salonSettings/main").get()).data();
  return data && typeof data.weeklySchedule === "object" && data.weeklySchedule !== null
    ? { weeklySchedule: data.weeklySchedule, dateOverrides: data.dateOverrides ?? {} }
    : undefined;
};

export const saveCallPreferenceCore = async (
  db: Firestore,
  raw: unknown,
  ctx: { now: number },
): Promise<{ callByAt: string }> => {
  const id = bookingIdOf(raw);
  const token = record(raw).token;
  const preference = parseCallPreference(record(raw).preference);
  if (!preference) throw new CommandError("invalid", "Please choose a time for us to call.");
  const note = noteOf(record(raw).note);
  const [salon, stored] = await Promise.all([loadSalon(db), db.doc("salonSettings/callSettings").get()]);
  const callBy = callByInstant(preference, ctx.now, callSettingsFrom(stored.data()).targetMinutes, salon);
  if (callBy === null) throw new CommandError("closed", "We can't call at that time. Please choose another.");

  return runTx(db, async (tx) => {
    const booking = await tx.get(db.doc(`bookings/${id}`));
    const call = await tx.get(db.doc(`calls/${id}`));
    const b = booking.data() as Booking | undefined;
    if (!b?.callToken || b.callToken !== token || !call.exists) {
      throw new CommandError("not-found", "That request could not be found.");
    }
    if (ctx.now - Date.parse(b.createdAt) > CALL_TOKEN_MINUTES * 60_000) {
      throw new CommandError("precondition", "This page has expired. We will call you as soon as possible.");
    }
    // once someone is on it, the choice stands
    if (call.get("status") === "waiting") {
      tx.update(call.ref, {
        preference,
        preferenceDefaulted: false,
        callByAt: iso(callBy),
        note: note || FieldValue.delete(),
      });
    }
    return { callByAt: iso(callBy) };
  });
};

export interface StaffContext {
  now: number;
  uid: string;
  role: "owner" | "stylist";
  name: string;
}

/** "I'll call": one person takes it, so two people do not both ring. { release: true } gives it back. */
export const claimCallCore = async (db: Firestore, raw: unknown, ctx: StaffContext): Promise<{ status: string }> => {
  const id = bookingIdOf(raw);
  const release = record(raw).release === true;
  return runTx(db, async (tx) => {
    const snap = await tx.get(db.doc(`calls/${id}`));
    if (!snap.exists) throw new CommandError("not-found", "That call could not be found.");
    const c = snap.data() as CallRecord;
    const mine = c.claimedBy === ctx.uid;
    if (release) {
      if (c.status !== "claimed" || !(mine || ctx.role === "owner")) {
        throw new CommandError("precondition", "That call isn't yours to give back.");
      }
      tx.update(snap.ref, {
        status: "waiting",
        claimedBy: FieldValue.delete(),
        claimedByName: FieldValue.delete(),
        claimedAt: FieldValue.delete(),
      });
      return { status: "waiting" };
    }
    if (c.status === "claimed" && !mine) {
      throw new CommandError("precondition", `${c.claimedByName ?? "Someone else"} is already calling.`);
    }
    if (c.status === "done" || c.status === "closed") {
      throw new CommandError("precondition", "That call is already finished.");
    }
    tx.update(snap.ref, { status: "claimed", claimedBy: ctx.uid, claimedByName: ctx.name, claimedAt: iso(ctx.now) });
    return { status: "claimed" };
  });
};

const OUTCOME_LABELS: Record<CallOutcome, string> = {
  confirmed: "Called, confirmed",
  changes: "Called, needs changes",
  no_answer: "Called, no answer",
  cancelled: "Called, client cancelled",
};

export const recordCallOutcomeCore = async (
  db: Firestore,
  raw: unknown,
  ctx: StaffContext,
): Promise<{ status: string }> => {
  const id = bookingIdOf(raw);
  const outcome = record(raw).outcome;
  if (typeof outcome !== "string" || !(outcome in OUTCOME_LABELS)) {
    throw new CommandError("invalid", "What happened on the call?");
  }
  const result = outcome as CallOutcome;
  const note = noteOf(record(raw).note);
  const target = callSettingsFrom((await db.doc("salonSettings/callSettings").get()).data()).targetMinutes;

  return runTx(db, async (tx) => {
    const call = await tx.get(db.doc(`calls/${id}`));
    const booking = await tx.get(db.doc(`bookings/${id}`));
    if (!call.exists) throw new CommandError("not-found", "That call could not be found.");
    const c = call.data() as CallRecord;
    if (c.status === "done" || c.status === "closed") {
      throw new CommandError("precondition", "That call is already finished.");
    }
    if (c.status === "claimed" && c.claimedBy !== ctx.uid && ctx.role !== "owner") {
      throw new CommandError("precondition", `${c.claimedByName ?? "Someone else"} is calling this client.`);
    }
    const attempts = c.attempts + 1;
    const status =
      result !== "no_answer" ? "done" : attempts >= MAX_CALL_ATTEMPTS ? "unreachable" : "waiting";
    tx.update(call.ref, {
      status,
      attempts,
      outcome: result,
      outcomeNote: note || FieldValue.delete(),
      claimedByName: ctx.name,
      ...(status === "waiting"
        ? { claimedBy: FieldValue.delete(), claimedAt: FieldValue.delete(), callByAt: iso(ctx.now + target * 60_000) }
        : {}),
    });
    if (booking.exists) {
      const label = `${OUTCOME_LABELS[result]} (${ctx.name}, asked for ${preferenceLabel(c.preference).toLowerCase()})${note ? `: ${note}` : ""}`;
      tx.update(booking.ref, {
        history: FieldValue.arrayUnion({ at: iso(ctx.now), type: "status", label }),
        ...(status === "done" ? { callStatus: "done" } : {}),
      });
    }
    return { status };
  });
};

/** After any booking write: a cancelled booking's call is closed, and the call shows the current time. */
export const callSyncCore = async (db: Firestore, id: string, after: Record<string, unknown> | undefined): Promise<void> => {
  if (after && !after.callStatus) return;
  const ref = db.doc(`calls/${id}`);
  const snap = await ref.get();
  if (!snap.exists) return;
  const c = snap.data() as CallRecord;
  const gone = !after || after.status === "cancelled" || after.status === "no_show";
  const patch: Record<string, unknown> = {};
  if (gone) {
    if (c.status !== "done" && c.status !== "closed") patch.status = "closed";
  } else {
    if (c.status === "closed") patch.status = "waiting";
    if (after.callStatus === "skipped") patch.status = "closed";
    for (const key of ["date", "time", "stylistName"] as const) {
      if (typeof after[key] === "string" && after[key] !== c[key]) patch[key] = after[key];
    }
  }
  if (Object.keys(patch).length > 0) await ref.update(patch);
};
