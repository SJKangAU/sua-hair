// functions/src/clients.ts
// The clients collection (DEC-044) on the server: keeping each client's document
// and card in step with their bookings, and the owner's housekeeping (recompute,
// merge, anonymise, export).
//
//   clients/{clientId}              owner only: profile + summary + blocked reason
//   clientCards/{clientId}          the slim copy a stylist may read (no spend)
//   clients/{id}/notes/{noteId}     append-only notes (written from the browser)
//   clients/{id}/records/{recId}    colour formulas and patch tests (written from the browser)
//   clients/{id}/audit/{entryId}    owner-only audit trail
//
// Everything derived from bookings is worked out by src/lib/clients.ts from the
// client's bookings alone, so there is exactly one definition and it can always be
// recomputed. Two ways it is kept current:
//   1. IN THE SAME TRANSACTION as a booking command (planClientWrite): the command
//      reads the client's bookings (an Admin-SDK transaction can query), puts its own
//      change over them in memory and writes the client with the booking.
//   2. By onBookingWritten (clientSync below) after ANY write - the owner's browser
//      writes, a stylist's status change, a delete. A browser transaction cannot
//      query, so it cannot do (1); the trigger makes those exact within seconds.
// A scheduled job (settleClients) also refreshes clients whose "next booking" has
// become a visit with the passing of the date.
// No client names, numbers or emails are logged.

import { randomUUID } from "node:crypto";
import {
  FieldValue,
  type DocumentReference,
  type Firestore,
  type Query,
  type Transaction,
} from "firebase-admin/firestore";
import { businessToday } from "../../src/lib/businessTime";
import {
  DELETED_NAME,
  buildClient,
  clientCardOf,
  clientIdFromPhone,
  isTombstone,
  type ClientManual,
  type ProfileBooking,
} from "../../src/lib/clients";
import {
  DEFAULT_CATEGORY_THRESHOLDS,
  effectiveThresholds,
  type CategoryThresholds,
} from "../../src/lib/clientCategories";
import { mergeMarketing } from "../../src/lib/marketing";
import type { Booking, Client, ClientAlert, ClientAuditAction, ClientSource } from "../../src/types";
import { CommandError } from "./commandErrors";
import { runTx } from "./tx";

const iso = (ms: number): string => new Date(ms).toISOString();

const MARKETING_KEYS = ["marketingOptIn", "marketingConsentAt", "marketingSource", "marketingOptOutAt"] as const;

/** The marketing fields of a merged client: the latest agreement and the latest unsubscribe of the two (a missing one is deleted). */
const mergedMarketing = (kept: FirebaseFirestore.DocumentData, gone: FirebaseFirestore.DocumentData): Record<string, unknown> => {
  const m = mergeMarketing(kept, gone);
  const out: Record<string, unknown> = {};
  for (const k of MARKETING_KEYS) out[k] = m[k] ?? FieldValue.delete();
  return out;
};

// ── Which client a booking belongs to ────────────────────────────────────────

type ClientBooking = Pick<Booking, "bookingType" | "clientId" | "customerPhone">;

export const isServiceBooking = (b: Pick<Booking, "bookingType">): boolean =>
  b.bookingType === "customer" || b.bookingType === "walkin";

/** The client a booking belongs to: its stored id, else its phone, else none. */
export const clientIdOfBooking = (b: ClientBooking): string | null => {
  if (!isServiceBooking(b)) return null;
  if (b.clientId) return b.clientId;
  return clientIdFromPhone(b.customerPhone);
};

// ── Loading a client's bookings ──────────────────────────────────────────────

const PROFILE_FIELDS: (keyof Booking)[] = [
  "bookingType",
  "status",
  "date",
  "time",
  "stylistId",
  "serviceId",
  "servicePrice",
  "services",
  "customerName",
  "customerEmail",
  "createdAt",
  "clientId",
  "customerPhone",
];

const toProfileBooking = (id: string, data: FirebaseFirestore.DocumentData): ProfileBooking & ClientBooking =>
  ({ id, ...data }) as ProfileBooking & ClientBooking;

const bookingQueries = (db: Firestore, clientId: string): Query[] => [
  db.collection("bookings").where("clientId", "==", clientId).select(...(PROFILE_FIELDS as string[])),
  // bookings made before the backfill have a phone but no clientId yet
  db.collection("bookings").where("customerPhone", "==", clientId).select(...(PROFILE_FIELDS as string[])),
];

const mergeSnapshots = (
  snaps: FirebaseFirestore.QuerySnapshot[],
  clientId: string,
): Map<string, ProfileBooking & ClientBooking> => {
  const out = new Map<string, ProfileBooking & ClientBooking>();
  for (const snap of snaps) {
    for (const d of snap.docs) {
      // A booking the phone query finds but that is linked to ANOTHER client (it was merged
      // into them) is not this client's. Without this, a trigger that runs after a merge
      // has deleted the old record would build it again from the moved booking.
      const linked = d.get("clientId");
      if (typeof linked === "string" && linked !== "" && linked !== clientId) continue;
      out.set(d.id, toProfileBooking(d.id, d.data()));
    }
  }
  return out;
};

// ── Building the documents ───────────────────────────────────────────────────

const manualOf = (data: FirebaseFirestore.DocumentData | undefined, lookupBlocked: boolean): ClientManual => ({
  tags: Array.isArray(data?.tags) ? (data!.tags as string[]) : [],
  blocked: data ? data.blocked === true : lookupBlocked,
  ...(data?.blockReason ? { blockReason: data.blockReason as string } : {}),
  ...(data?.smsOptOut === true ? { smsOptOut: true } : {}),
  ...(data?.marketingOptIn === true ? { marketingOptIn: true } : {}),
  ...(typeof data?.marketingConsentAt === "string" ? { marketingConsentAt: data.marketingConsentAt as string } : {}),
  ...(typeof data?.marketingSource === "string" ? { marketingSource: data.marketingSource as ClientManual["marketingSource"] } : {}),
  ...(typeof data?.marketingOptOutAt === "string" ? { marketingOptOutAt: data.marketingOptOutAt as string } : {}),
  ...(typeof data?.marketingToken === "string" ? { marketingToken: data.marketingToken as string } : {}),
  ...(typeof data?.winBackSentAt === "string" ? { winBackSentAt: data.winBackSentAt as string } : {}),
  ...(data?.email ? { email: data.email as string } : {}),
  ...(data?.name ? { name: data.name as string } : {}),
  ...(data?.nameOverride ? { nameOverride: true } : {}),
  ...(data?.source ? { source: data.source as ClientSource } : {}),
  ...(data?.createdAt ? { createdAt: data.createdAt as string } : {}),
  ...(Array.isArray(data?.aliases) ? { aliases: data!.aliases as string[] } : {}),
  ...(typeof data?.birthday === "string" && data.birthday ? { birthday: data.birthday as string } : {}),
  ...(typeof data?.pronouns === "string" && data.pronouns ? { pronouns: data.pronouns as string } : {}),
  ...(typeof data?.preferredContact === "string" ? { preferredContact: data.preferredContact as ClientManual["preferredContact"] } : {}),
  ...(typeof data?.allergies === "string" && data.allergies ? { allergies: data.allergies as string } : {}),
});

const THRESHOLDS_PATH = "privateSettings/clientCategories";
const MAX_ALERTS = 5;

/** The alert notes of a client, newest first (what the client and its card carry). */
export const alertsOfNotes = (docs: { id: string; data(): FirebaseFirestore.DocumentData }[]): ClientAlert[] =>
  docs
    .map((d) => ({ noteId: d.id, text: String(d.data().text ?? ""), at: String(d.data().createdAt ?? "") }))
    .filter((a) => a.text)
    .sort((a, b) => b.at.localeCompare(a.at) || a.noteId.localeCompare(b.noteId))
    .slice(0, MAX_ALERTS)
    .map(({ noteId, text }) => ({ noteId, text }));

const alertQuery = (db: Firestore, clientId: string): Query =>
  db.collection(`clients/${clientId}/notes`).where("alert", "==", true);

const clientRef = (db: Firestore, id: string): DocumentReference => db.doc(`clients/${id}`);
const cardRef = (db: Firestore, id: string): DocumentReference => db.doc(`clientCards/${id}`);

/** The documents a client should have, given its bookings and its current record. */
export const clientDocuments = (
  clientId: string,
  bookings: (ProfileBooking & ClientBooking)[],
  existing: FirebaseFirestore.DocumentData | undefined,
  lookupBlocked: boolean,
  nowMs: number,
  thresholds: CategoryThresholds = DEFAULT_CATEGORY_THRESHOLDS,
  alerts: ClientAlert[] = [],
): { client: Omit<Client, "id">; card: ReturnType<typeof clientCardOf> } => {
  const client = buildClient(
    clientId,
    bookings,
    { ...manualOf(existing, lookupBlocked), alerts },
    businessToday(nowMs),
    iso(nowMs),
    thresholds,
  );
  // an anonymised client stays anonymised
  if (existing?.anonymised) client.anonymised = true;
  return { client, card: clientCardOf(client, clientId) };
};

export interface ClientOverlay {
  /** The booking after the command's change (replaces the stored one with that id). */
  booking?: (ProfileBooking & ClientBooking) & { id: string };
  /** A booking that is going away. */
  removeId?: string;
}

/**
 * Reads what is needed, INSIDE a transaction and before any write, and returns the
 * function that writes the client and its card. The command calls it after its own
 * reads and before its first write, then calls the returned function with its
 * writes. A booking with no valid phone, a tombstone, a break: no client, no-op.
 */
export const planClientWrite = async (
  tx: Transaction,
  db: Firestore,
  clientId: string | null,
  overlay: ClientOverlay,
  nowMs: number,
  options: { source?: ClientSource; setClientIdOn?: string } = {},
): Promise<() => void> => {
  if (!clientId || isTombstone(clientId)) return () => undefined;
  const [existing, lookup, settings, alertSnap, ...snaps] = await Promise.all([
    tx.get(clientRef(db, clientId)),
    tx.get(db.doc(`customerLookups/${clientId}`)),
    tx.get(db.doc(THRESHOLDS_PATH)),
    tx.get(alertQuery(db, clientId)),
    ...bookingQueries(db, clientId).map((q) => tx.get(q)),
  ]);
  const bookings = mergeSnapshots(snaps, clientId);
  if (overlay.removeId) bookings.delete(overlay.removeId);
  if (overlay.booking) bookings.set(overlay.booking.id, overlay.booking);

  const data = existing.exists ? existing.data() : undefined;
  const withSource = data || !options.source ? data : { source: options.source };
  const { client, card } = clientDocuments(
    clientId,
    [...bookings.values()],
    withSource,
    lookup.get("blocked") === true,
    nowMs,
    effectiveThresholds(settings.exists ? settings.data() : undefined),
    alertsOfNotes(alertSnap.docs),
  );
  return () => {
    tx.set(clientRef(db, clientId), client);
    tx.set(cardRef(db, clientId), card);
    if (options.setClientIdOn) {
      tx.update(db.doc(`bookings/${options.setClientIdOn}`), { clientId });
    }
  };
};

/**
 * Recompute one client (the trigger, the owner's repair, merge). The reads and the write
 * are ONE transaction: a trigger that arrives late, after a merge or an anonymise has
 * deleted the client, must not write back the record it read a moment earlier. With the
 * read inside the transaction, the delete either lands first (the retry finds nothing to
 * build) or after (it removes what was written).
 */
export const recomputeClient = async (
  db: Firestore,
  clientId: string,
  nowMs: number,
): Promise<{ changed: boolean; exists: boolean }> => {
  if (isTombstone(clientId)) return { changed: false, exists: false };
  return runTx(db, async (tx) => {
    const [existing, lookup, settings, alertSnap, ...snaps] = await Promise.all([
      tx.get(clientRef(db, clientId)),
      tx.get(db.doc(`customerLookups/${clientId}`)),
      tx.get(db.doc(THRESHOLDS_PATH)),
      tx.get(alertQuery(db, clientId)),
      ...bookingQueries(db, clientId).map((q) => tx.get(q)),
    ]);
    const bookings = [...mergeSnapshots(snaps, clientId).values()];
    const data = existing.exists ? existing.data() : undefined;
    // a client with no bookings and no record is nothing (an unknown number)
    if (!data && bookings.length === 0 && lookup.exists === false) return { changed: false, exists: false };
    const { client, card } = clientDocuments(
      clientId,
      bookings,
      data,
      lookup.get("blocked") === true,
      nowMs,
      effectiveThresholds(settings.exists ? settings.data() : undefined),
      alertsOfNotes(alertSnap.docs),
    );
    // keep the stored createdAt/updatedAt stable when nothing else changed
    const stable = (c: Record<string, unknown>) => {
      const { updatedAt: _u, ...rest } = c;
      void _u;
      return JSON.stringify(rest, Object.keys(rest).sort());
    };
    const unchanged = !!data && stable(data) === stable(client as unknown as Record<string, unknown>);
    if (!unchanged) {
      tx.set(clientRef(db, clientId), client);
      tx.set(cardRef(db, clientId), card);
    }
    return { changed: !unchanged, exists: true };
  });
};

/** Recompute every client (owner repair, nightly settle). Returns counts only. */
export const recomputeAllClients = async (
  db: Firestore,
  nowMs: number,
  onlyIds?: string[],
): Promise<{ checked: number; changed: number }> => {
  let ids = onlyIds;
  if (!ids) {
    const all = await db.collection("clients").select().get();
    ids = all.docs.map((d) => d.id);
  }
  let changed = 0;
  for (const id of ids) {
    const r = await recomputeClient(db, id, nowMs);
    if (r.changed) changed += 1;
  }
  return { checked: ids.length, changed };
};

/**
 * The date has moved on: clients whose next booking is now a visit need refreshing, and so do
 * the badges (a visit leaves the 12-month window, a client passes 120 days without one), which
 * change with the date alone. Every client with a visit is recomputed; a client whose figures
 * did not change is not written. Runs a few at a time so a few thousand clients finish well
 * inside the schedule's time limit.
 */
export const settleClients = async (db: Firestore, nowMs: number): Promise<number> => {
  const today = businessToday(nowMs);
  const [due, visited] = await Promise.all([
    db
      .collection("clients")
      .where("nextBookingDate", ">", "")
      .where("nextBookingDate", "<=", today)
      .select()
      .get(),
    db.collection("clients").where("totalVisits", ">", 0).select().get(),
  ]);
  const ids = [...new Set([...due.docs, ...visited.docs].map((d) => d.id))];
  let changed = 0;
  const CONCURRENCY = 10;
  for (let i = 0; i < ids.length; i += CONCURRENCY) {
    const results = await Promise.all(ids.slice(i, i + CONCURRENCY).map((id) => recomputeClient(db, id, nowMs)));
    changed += results.filter((r) => r.changed).length;
  }
  return changed;
};


/** The appointment note's id in the client's notes: one per booking, so an edit updates it. */
export const bookingNoteId = (bookingId: string): string => `booking-${bookingId}`;

const noteText = (v: unknown): string => (typeof v === "string" ? v.trim().slice(0, 2000) : "");

/**
 * Copies a booking's staff note into its client's history (DEC-084): one note per booking, id
 * "booking-<bookingId>", linked to the booking with its date and service. Editing the booking's
 * note updates that entry (its alert and pin, set by staff on the client, are kept); clearing it
 * or deleting the booking removes the entry. A client that no longer exists (merged, anonymised)
 * is never recreated for a note: the check and the write are one transaction.
 */
export const syncBookingNote = async (
  db: Firestore,
  clientId: string | null,
  bookingId: string,
  booking: FirebaseFirestore.DocumentData | undefined,
  nowMs: number,
): Promise<void> => {
  if (!clientId || isTombstone(clientId)) return;
  const noteRef = db.doc(`clients/${clientId}/notes/${bookingNoteId(bookingId)}`);
  const text = booking ? noteText(booking.staffNote) : "";
  await runTx(db, async (tx) => {
    const [client, note] = await Promise.all([tx.get(clientRef(db, clientId)), tx.get(noteRef)]);
    if (!text || !client.exists) {
      if (note.exists) tx.delete(noteRef);
      return;
    }
    const b = booking!;
    const service =
      Array.isArray(b.services) && b.services.length
        ? b.services.map((s: { name?: string }) => s.name).filter(Boolean).join(", ")
        : String(b.serviceName ?? "");
    const link = {
      text,
      authorUid: String(b.staffNoteByUid ?? ""),
      authorName: String(b.staffNoteBy ?? "Staff").slice(0, 100),
      bookingId,
      bookingDate: String(b.date ?? ""),
      serviceName: service.slice(0, 200),
    };
    if (!note.exists) {
      tx.set(noteRef, {
        ...link,
        createdAt: typeof b.staffNoteAt === "string" ? b.staffNoteAt : iso(nowMs),
        pinned: false,
      });
    } else if (note.get("text") !== text || note.get("bookingDate") !== link.bookingDate || note.get("serviceName") !== link.serviceName) {
      tx.update(noteRef, { ...link, editedAt: typeof b.staffNoteAt === "string" ? b.staffNoteAt : iso(nowMs) });
    }
  });
};

// ── The trigger: keep clients exact after any booking write ──────────────────

export const clientSyncCore = async (
  db: Firestore,
  before: FirebaseFirestore.DocumentData | undefined,
  after: FirebaseFirestore.DocumentData | undefined,
  bookingId: string,
  nowMs: number,
): Promise<void> => {
  const ids = new Set<string>();
  for (const data of [before, after]) {
    if (!data) continue;
    const id = clientIdOfBooking(data as ClientBooking);
    if (id) ids.add(id);
  }
  // a booking with a phone but no clientId yet gets one (this is what links old bookings
  // as they are touched; the backfill does the rest in bulk)
  if (after && isServiceBooking(after as ClientBooking)) {
    const id = clientIdOfBooking(after as ClientBooking);
    if (id && !isTombstone(id) && after.clientId !== id) {
      await db.doc(`bookings/${bookingId}`).update({ clientId: id });
    }
  }
  // the staff note on the booking is mirrored into the client's history (and removed from the
  // client it left, if the booking moved to another)
  const afterId = after && isServiceBooking(after as ClientBooking) ? clientIdOfBooking(after as ClientBooking) : null;
  const beforeId = before && isServiceBooking(before as ClientBooking) ? clientIdOfBooking(before as ClientBooking) : null;
  for (const id of ids) await recomputeClient(db, id, nowMs);
  // only bookings that have, or had, a staff note need the extra transaction
  if (!noteText(before?.staffNote) && !noteText(after?.staffNote)) return;
  if (beforeId && beforeId !== afterId) await syncBookingNote(db, beforeId, bookingId, undefined, nowMs);
  if (afterId) await syncBookingNote(db, afterId, bookingId, after, nowMs);
};

// ── Owner housekeeping ───────────────────────────────────────────────────────

export interface Actor {
  uid: string;
  name: string;
}

const writeAudit = (
  db: Firestore,
  clientId: string,
  action: ClientAuditAction,
  actor: Actor,
  nowMs: number,
  detail?: string,
) =>
  db.collection(`clients/${clientId}/audit`).add({
    action,
    byUid: actor.uid,
    byName: actor.name,
    at: iso(nowMs),
    ...(detail ? { detail } : {}),
  });

const BATCH = 400;

const batched = async <T>(
  db: Firestore,
  items: T[],
  apply: (batch: FirebaseFirestore.WriteBatch, item: T) => void,
): Promise<void> => {
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = db.batch();
    for (const item of items.slice(i, i + BATCH)) apply(batch, item);
    await batch.commit();
  }
};

const idOfRaw = (raw: unknown, field: string): string => {
  const v = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>)[field] : null;
  if (typeof v !== "string" || !/^(0\d{9}|deleted-[A-Za-z0-9-]{8,40})$/.test(v)) {
    throw new CommandError("invalid", "Which client?");
  }
  return v;
};

/** Move every booking and note of `mergeId` onto `keepId`, then remove `mergeId`. */
export const mergeClientsCore = async (
  db: Firestore,
  raw: unknown,
  actor: Actor,
  nowMs: number,
): Promise<{ moved: number; notesMoved: number }> => {
  const keepId = idOfRaw(raw, "keepId");
  const mergeId = idOfRaw(raw, "mergeId");
  if (keepId === mergeId) throw new CommandError("invalid", "Choose two different clients.");
  if (isTombstone(keepId) || isTombstone(mergeId)) {
    throw new CommandError("precondition", "An anonymised client can't be merged.");
  }
  const [keep, merge] = await Promise.all([clientRef(db, keepId).get(), clientRef(db, mergeId).get()]);
  if (!keep.exists || !merge.exists) throw new CommandError("not-found", "That client could not be found.");

  // Bookings: by clientId and by phone (not yet linked), all moved to the kept client
  const snaps = await Promise.all(
    [
      db.collection("bookings").where("clientId", "==", mergeId),
      db.collection("bookings").where("customerPhone", "==", mergeId),
    ].map((q) => q.select("clientId").get()),
  );
  const ids = [...new Set(snaps.flatMap((s) => s.docs.map((d) => d.id)))];
  await batched(db, ids, (batch, id) => {
    batch.update(db.doc(`bookings/${id}`), { clientId: keepId });
  });

  // Colour formulas and patch tests, then notes: copied with their authors and dates, then the merged client's removed
  const records = await db.collection(`clients/${mergeId}/records`).get();
  await batched(db, records.docs, (batch, d) => {
    batch.set(db.doc(`clients/${keepId}/records/${d.id}`), d.data());
    batch.delete(d.ref);
  });
  const notes = await db.collection(`clients/${mergeId}/notes`).get();
  await batched(db, notes.docs, (batch, d) => {
    batch.set(db.doc(`clients/${keepId}/notes/${d.id}`), d.data());
    batch.delete(d.ref);
  });

  // The merged client's name becomes an alias of the kept one, and its tags / blocked flag
  // are carried over (blocked wins: the safer option)
  const kept = keep.data()!;
  const gone = merge.data()!;
  const aliases = [...new Set([...(kept.aliases ?? []), gone.name, ...(gone.aliases ?? [])])].filter(
    (a) => a && a !== kept.name,
  );
  await clientRef(db, keepId).update({
    aliases: aliases.slice(0, 10),
    tags: [...new Set([...(kept.tags ?? []), ...(gone.tags ?? [])])],
    blocked: kept.blocked === true || gone.blocked === true,
    // not wanting texts wins too
    ...(kept.smsOptOut === true || gone.smsOptOut === true ? { smsOptOut: true } : {}),
    // marketing: the latest agreement, and the latest unsubscribe, of the two records
    ...mergedMarketing(kept, gone),
    ...(gone.blocked === true && !kept.blockReason && gone.blockReason ? { blockReason: gone.blockReason } : {}),
    // profile details: the kept client's own win; allergies are joined so none is lost
    ...(!kept.birthday && gone.birthday ? { birthday: gone.birthday } : {}),
    ...(!kept.pronouns && gone.pronouns ? { pronouns: gone.pronouns } : {}),
    ...(!kept.preferredContact && gone.preferredContact ? { preferredContact: gone.preferredContact } : {}),
    ...(gone.allergies && gone.allergies !== kept.allergies
      ? { allergies: [kept.allergies, gone.allergies].filter(Boolean).join("; ").slice(0, 500) }
      : {}),
  });
  await db.doc(`customerLookups/${mergeId}`).delete().catch(() => undefined);
  await Promise.all([clientRef(db, mergeId).delete(), cardRef(db, mergeId).delete()]);
  await recomputeClient(db, keepId, nowMs);
  await writeAudit(db, keepId, "merge", actor, nowMs, `merged one client (${ids.length} bookings, ${notes.size} notes)`);
  return { moved: ids.length, notesMoved: notes.size };
};

/**
 * Anonymise a client: name, phone, email and notes go; the bookings and their
 * totals stay for the accounts, pointing at a tombstone id instead of the client.
 * The audit entry is kept under the tombstone id.
 */
export const anonymiseClientCore = async (
  db: Firestore,
  raw: unknown,
  actor: Actor,
  nowMs: number,
): Promise<{ anonymisedBookings: number }> => {
  const clientId = idOfRaw(raw, "clientId");
  if (isTombstone(clientId)) throw new CommandError("precondition", "That client is already anonymised.");
  const snaps = await Promise.all(
    [
      db.collection("bookings").where("clientId", "==", clientId),
      db.collection("bookings").where("customerPhone", "==", clientId),
    ].map((q) => q.select("clientId").get()),
  );
  const ids = [...new Set(snaps.flatMap((s) => s.docs.map((d) => d.id)))];
  const tombstone = `${"deleted-"}${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await batched(db, ids, (batch, id) => {
    batch.update(db.doc(`bookings/${id}`), {
      clientId: tombstone,
      customerName: DELETED_NAME,
      customerNameLower: FieldValue.delete(),
      customerPhone: null,
      customerEmail: null,
      notes: null,
      // the staff note on the appointment is about the person too
      staffNote: FieldValue.delete(),
      staffNoteBy: FieldValue.delete(),
      staffNoteByUid: FieldValue.delete(),
      staffNoteAt: FieldValue.delete(),
      // the colour consultation answers are health information about the person
      consultation: FieldValue.delete(),
      anonymisedAt: iso(nowMs),
    });
  });
  // notes, then the client, its card and the visit record
  const notes = await db.collection(`clients/${clientId}/notes`).get();
  await batched(db, notes.docs, (batch, d) => batch.delete(d.ref));
  const records = await db.collection(`clients/${clientId}/records`).get();
  await batched(db, records.docs, (batch, d) => batch.delete(d.ref));
  const audit = await db.collection(`clients/${clientId}/audit`).get();
  await batched(db, audit.docs, (batch, d) => batch.delete(d.ref));
  await Promise.all([
    clientRef(db, clientId).delete(),
    cardRef(db, clientId).delete(),
    db.doc(`customerLookups/${clientId}`).delete().catch(() => undefined),
  ]);
  // No client document is kept: the bookings stay (and carry the totals for the
  // accounts) under the tombstone id, which holds no personal data.
  await writeAudit(db, tombstone, "anonymise", actor, nowMs, `anonymised a client (${ids.length} bookings kept)`);
  return { anonymisedBookings: ids.length };
};

/** Everything held about one client, for a privacy request (JSON). */
export const exportClientDataCore = async (
  db: Firestore,
  raw: unknown,
  actor: Actor,
  nowMs: number,
): Promise<Record<string, unknown>> => {
  const clientId = idOfRaw(raw, "clientId");
  const [client, lookup, notes, records, audit, ...snaps] = await Promise.all([
    clientRef(db, clientId).get(),
    db.doc(`customerLookups/${clientId}`).get(),
    db.collection(`clients/${clientId}/notes`).get(),
    db.collection(`clients/${clientId}/records`).get(),
    db.collection(`clients/${clientId}/audit`).get(),
    ...[
      db.collection("bookings").where("clientId", "==", clientId),
      db.collection("bookings").where("customerPhone", "==", clientId),
    ].map((q) => q.get()),
  ]);
  if (!client.exists) throw new CommandError("not-found", "That client could not be found.");
  const bookings = new Map<string, unknown>();
  for (const s of snaps) for (const d of s.docs) bookings.set(d.id, { id: d.id, ...d.data() });
  await writeAudit(db, clientId, "export", actor, nowMs, "exported this client's data");
  return {
    exportedAt: iso(nowMs),
    client: { id: client.id, ...client.data() },
    visitRecord: lookup.exists ? lookup.data() : null,
    notes: notes.docs.map((d) => ({ id: d.id, ...d.data() })),
    records: records.docs.map((d) => ({ id: d.id, ...d.data() })),
    audit: audit.docs.map((d) => ({ id: d.id, ...d.data() })),
    bookings: [...bookings.values()],
  };
};
