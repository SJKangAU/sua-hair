// clientActions.ts
// What the owner (and, for notes, a stylist) writes to a client from the browser.
// Everything that needs a client's whole booking history (merge, anonymise, export,
// recompute) goes through the functions instead (clientCommands.ts).
//
//   saveClientDetails  name / email / tags / profile  -> clients + clientCards + an audit entry
//   setClientBlocked   block / unblock      -> clients + clientCards + the visit
//                      record's flag (which the booking command also reads) + audit
//   addNote / setNotePinned / deleteNote    -> clients/{id}/notes
//
// The batch or transaction writes the client, its card and the audit entry together,
// so the three can never disagree.

import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  runTransaction,
  updateDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import {
  MAX_ALLERGIES,
  MAX_PRONOUNS,
  MAX_TOKENS,
  PREFERRED_CONTACTS,
  cleanBirthday,
  cleanProfileText,
  nameKeys,
  nameTokens,
  tidyName,
} from "./clients";
import { cleanRecord, recordProblem, type NewRecord } from "./clientRecords";
import type { ClientAuditAction, PreferredContact } from "../types";

export interface Actor {
  uid: string;
  name: string;
}

const auditEntry = (action: ClientAuditAction, actor: Actor, detail?: string) => ({
  action,
  byUid: actor.uid,
  byName: actor.name,
  at: new Date().toISOString(),
  ...(detail ? { detail } : {}),
});

export const MAX_TAGS = 10;
export const cleanTags = (raw: string[]): string[] =>
  [...new Set(raw.map((t) => tidyName(t).toLowerCase().slice(0, 30)).filter(Boolean))].slice(0, MAX_TAGS);

export interface DetailsPatch {
  name: string;
  email: string;
  tags: string[];
  // Profile details; left out = leave as they are, "" = clear
  birthday?: string;
  pronouns?: string;
  preferredContact?: PreferredContact | "";
  allergies?: string;
}

export const saveClientDetails = async (
  db: Firestore,
  clientId: string,
  patch: DetailsPatch,
  aliases: string[],
  actor: Actor,
  nameChanged: boolean,
): Promise<void> => {
  const name = tidyName(patch.name);
  if (!name) throw new Error("A name is required.");
  const tags = cleanTags(patch.tags);
  const email = patch.email.trim();
  const birthday = patch.birthday === undefined ? undefined : cleanBirthday(patch.birthday);
  if (birthday === null) throw new Error("That birthday isn't a real date.");
  const pronouns = patch.pronouns === undefined ? undefined : cleanProfileText(patch.pronouns, MAX_PRONOUNS);
  const allergies = patch.allergies === undefined ? undefined : cleanProfileText(patch.allergies, MAX_ALLERGIES);
  const contact =
    patch.preferredContact === undefined
      ? undefined
      : PREFERRED_CONTACTS.includes(patch.preferredContact as PreferredContact)
        ? patch.preferredContact
        : "";
  // undefined leaves a field alone; "" clears it
  const profile = (key: string, v: string | undefined) => (v === undefined ? {} : { [key]: v || deleteField() });
  const keys = nameKeys(name);
  const searchTokens = [...new Set([...keys.searchTokens, ...aliases.flatMap(nameTokens)])].slice(0, MAX_TOKENS);
  const batch = writeBatch(db);
  batch.update(doc(db, "clients", clientId), {
    name,
    nameLower: keys.nameLower,
    searchTokens,
    // setting the name by hand means later bookings no longer rename the client
    ...(nameChanged ? { nameOverride: true } : {}),
    email: email || deleteField(),
    tags,
    ...profile("birthday", birthday),
    ...profile("pronouns", pronouns),
    ...profile("preferredContact", contact),
    ...profile("allergies", allergies),
    updatedAt: new Date().toISOString(),
  });
  batch.update(doc(db, "clientCards", clientId), {
    name,
    nameLower: keys.nameLower,
    searchTokens,
    tags,
    // the card carries only what a stylist may see
    ...profile("pronouns", pronouns),
    ...profile("allergies", allergies),
  });
  batch.set(doc(collection(db, "clients", clientId, "audit")), auditEntry("edit", actor, "edited details"));
  await batch.commit();
};

// Adds allergy / sensitivity text to a client (and the card a stylist reads), keeping what is
// there. "already" when the text is already on the record. Used by "copy to client record" on a
// colour consultation; nothing writes this automatically.
export const addClientAllergies = async (
  db: Firestore,
  clientId: string,
  text: string,
  actor: Actor,
): Promise<"added" | "already"> => {
  const clean = cleanProfileText(text, MAX_ALLERGIES);
  if (!clean) return "already";
  return runTransaction(db, async (tx) => {
    const ref = doc(db, "clients", clientId);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("This client's record could not be found.");
    const current = (snap.get("allergies") as string | undefined) ?? "";
    if (current.toLowerCase().includes(clean.toLowerCase())) return "already" as const;
    const next = (current ? `${current}; ${clean}` : clean).slice(0, MAX_ALLERGIES);
    tx.update(ref, { allergies: next, updatedAt: new Date().toISOString() });
    tx.update(doc(db, "clientCards", clientId), { allergies: next });
    tx.set(
      doc(collection(db, "clients", clientId, "audit")),
      auditEntry("edit", actor, "added allergy notes from a colour consultation"),
    );
    return "added" as const;
  });
};

export const setClientBlocked = async (
  db: Firestore,
  clientId: string,
  blocked: boolean,
  reason: string,
  actor: Actor,
): Promise<void> => {
  const cleanReason = tidyName(reason).slice(0, 200);
  await runTransaction(db, async (tx) => {
    const lookupRef = doc(db, "customerLookups", clientId);
    const lookup = await tx.get(lookupRef);
    tx.update(doc(db, "clients", clientId), {
      blocked,
      blockReason: blocked && cleanReason ? cleanReason : deleteField(),
      updatedAt: new Date().toISOString(),
    });
    tx.update(doc(db, "clientCards", clientId), { blocked });
    // the visit record's flag is read by the booking command too, so it follows
    if (lookup.exists()) tx.update(lookupRef, { blocked: blocked ? true : deleteField() });
    tx.set(
      doc(collection(db, "clients", clientId, "audit")),
      auditEntry(blocked ? "block" : "unblock", actor, blocked ? "blocked this client" : "unblocked this client"),
    );
  });
};

// Texts on or off for one client (FR-024). Only the client record carries the flag:
// the booking functions read it before every text, and it is not part of the card a
// stylist can see.
export const setClientSmsOptOut = async (
  db: Firestore,
  clientId: string,
  optOut: boolean,
  actor: Actor,
): Promise<void> => {
  const batch = writeBatch(db);
  batch.update(doc(db, "clients", clientId), {
    smsOptOut: optOut ? true : deleteField(),
    updatedAt: new Date().toISOString(),
  });
  batch.set(
    doc(collection(db, "clients", clientId, "audit")),
    auditEntry("edit", actor, optOut ? "stopped booking texts" : "allowed booking texts"),
  );
  await batch.commit();
};

// Invitations to come back on or off for one client (FR-030). Recording consent is the owner
// saying "this person told me they would like to hear from us" (a conversation at the desk,
// say); stopping is the same as the client pressing the link in an invitation. The latest of
// the two decides (src/lib/marketing.ts), and the history keeps who did it.
export const setClientMarketing = async (
  db: Firestore,
  clientId: string,
  agree: boolean,
  actor: Actor,
): Promise<void> => {
  const now = new Date().toISOString();
  const batch = writeBatch(db);
  batch.update(
    doc(db, "clients", clientId),
    agree
      ? { marketingOptIn: true, marketingConsentAt: now, marketingSource: "owner-recorded", updatedAt: now }
      : { marketingOptIn: deleteField(), marketingOptOutAt: now, updatedAt: now },
  );
  batch.set(
    doc(collection(db, "clients", clientId, "audit")),
    auditEntry("edit", actor, agree ? "recorded that they agreed to hear about coming back" : "stopped invitations to come back"),
  );
  await batch.commit();
};

// A colour formula or patch test (FR-031): added, never edited; the owner or its author deletes a
// wrong one. Allowed by the rules to the owner and to a stylist with the "edit client records"
// permission (who may open this client).
export const addClientRecord = async (db: Firestore, clientId: string, input: NewRecord, author: Actor): Promise<void> => {
  const problem = recordProblem(input);
  if (problem) throw new Error(problem);
  await addDoc(collection(db, "clients", clientId, "records"), {
    ...cleanRecord(input),
    authorUid: author.uid,
    authorName: author.name.slice(0, 100),
    createdAt: new Date().toISOString(),
  });
};

export const deleteClientRecord = (db: Firestore, clientId: string, recordId: string) =>
  deleteDoc(doc(db, "clients", clientId, "records", recordId));

export const MAX_NOTE_LENGTH = 2000;

export const addNote = async (
  db: Firestore,
  clientId: string,
  text: string,
  author: Actor,
  alert = false,
): Promise<void> => {
  const clean = text.trim();
  if (!clean) throw new Error("Write something first.");
  if (clean.length > MAX_NOTE_LENGTH) throw new Error(`A note can be up to ${MAX_NOTE_LENGTH} characters.`);
  await addDoc(collection(db, "clients", clientId, "notes"), {
    text: clean,
    authorUid: author.uid,
    authorName: author.name.slice(0, 100),
    createdAt: new Date().toISOString(),
    pinned: false,
    ...(alert ? { alert: true } : {}),
  });
};

export const setNotePinned = (db: Firestore, clientId: string, noteId: string, pinned: boolean) =>
  updateDoc(doc(db, "clients", clientId, "notes", noteId), { pinned });

// Marks a note as an alert (shown wherever the client appears) or clears it
export const setNoteAlert = (db: Firestore, clientId: string, noteId: string, alert: boolean) =>
  updateDoc(doc(db, "clients", clientId, "notes", noteId), { alert });

// The author (or the owner) rewrites a note's text; the edit is stamped
export const editNoteText = async (db: Firestore, clientId: string, noteId: string, text: string): Promise<void> => {
  const clean = text.trim();
  if (!clean) throw new Error("A note can't be empty. Delete it instead.");
  if (clean.length > MAX_NOTE_LENGTH) throw new Error(`A note can be up to ${MAX_NOTE_LENGTH} characters.`);
  await updateDoc(doc(db, "clients", clientId, "notes", noteId), { text: clean, editedAt: new Date().toISOString() });
};

export const deleteNote = (db: Firestore, clientId: string, noteId: string) =>
  deleteDoc(doc(db, "clients", clientId, "notes", noteId));

// The reminder shown wherever a note is written (clients may ask to see what is held about them)
export const NOTES_HINT = "Keep notes factual and professional. Clients can ask to see what is held about them.";
