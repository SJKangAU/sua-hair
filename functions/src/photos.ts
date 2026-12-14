// functions/src/photos.ts
// Clients' hair photos. Storage is closed to every browser (storage.rules); these functions
// are the only way in and out, so no photo ever has a public address. A booking records the
// names of its photos ("current-0"); the files are client-photos/{bookingId}/{name}.jpg.

import { FieldValue, type Firestore } from "firebase-admin/firestore";
import {
  MAX_PHOTO_BYTES,
  PHOTO_RETENTION_DAYS,
  PHOTO_TOKEN_MINUTES,
  isJpeg,
  photoName,
  photoPath,
} from "../../src/lib/photos";
import type { Booking } from "../../src/types";
import { CommandError } from "./commandErrors";
import { LIMITS, consumeRateLimit } from "./limits";

/** The few things needed of Storage, so tests can use memory instead. */
export interface PhotoStore {
  save(path: string, bytes: Buffer): Promise<void>;
  /** null when there is no such file */
  read(path: string): Promise<Buffer | null>;
  remove(path: string): Promise<void>;
  list(prefix: string): Promise<{ path: string; createdAt: number }[]>;
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

const record = (raw: unknown): Record<string, unknown> =>
  typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};

const bookingIdOf = (raw: unknown): string => {
  const id = record(raw).bookingId;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new CommandError("invalid", "Which booking?");
  return id;
};

/** public: the token came back with this client's own request, and lasts an hour. */
export const uploadPhotoCore = async (
  db: Firestore,
  store: PhotoStore,
  raw: unknown,
  ctx: { now: number; ip?: string },
): Promise<{ name: string }> => {
  if (ctx.ip) await consumeRateLimit(db, "photo-ip", ctx.ip, LIMITS.photoPerIp, ctx.now);
  const id = bookingIdOf(raw);
  const { token, slot, index, data } = record(raw);
  const name = photoName(slot, index);
  if (!name || typeof data !== "string") throw new CommandError("invalid", "That photo could not be accepted.");
  if (data.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4) {
    throw new CommandError("invalid", "That photo is too large. The limit is 5 MB.");
  }
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > MAX_PHOTO_BYTES || !isJpeg(bytes)) {
    throw new CommandError("invalid", "That photo could not be accepted.");
  }

  const ref = db.doc(`bookings/${id}`);
  const b = (await ref.get()).data() as Booking | undefined;
  if (!b?.photoToken || b.photoToken !== token) throw new CommandError("not-found", "That request could not be found.");
  if (ctx.now - Date.parse(b.createdAt) > PHOTO_TOKEN_MINUTES * 60_000 || (b.status !== "pending" && b.status !== "confirmed")) {
    throw new CommandError("precondition", "Photos can no longer be added to this request.");
  }
  // the same name again replaces the file, so there are never more than four
  await store.save(photoPath(id, name), bytes);
  await ref.update({ photos: FieldValue.arrayUnion(name) });
  return { name };
};

/** staff: the photos of one booking, as data the page can show. */
export const bookingPhotosCore = async (
  db: Firestore,
  store: PhotoStore,
  raw: unknown,
): Promise<{ photos: { name: string; dataUrl: string }[] }> => {
  const id = bookingIdOf(raw);
  const b = (await db.doc(`bookings/${id}`).get()).data() as Booking | undefined;
  if (!b) throw new CommandError("not-found", "That booking could not be found.");
  const photos = await Promise.all(
    [...(b.photos ?? [])].sort().map(async (name) => {
      const bytes = await store.read(photoPath(id, name));
      return bytes ? { name, dataUrl: `data:image/jpeg;base64,${bytes.toString("base64")}` } : null;
    }),
  );
  return { photos: photos.filter((p): p is { name: string; dataUrl: string } => p !== null) };
};

/** Removes every photo of these bookings (a client being anonymised). */
export const deletePhotosFor = async (store: PhotoStore, bookingIds: string[]): Promise<number> => {
  let removed = 0;
  for (const id of bookingIds) {
    for (const file of await store.list(`client-photos/${id}/`)) {
      await store.remove(file.path);
      removed += 1;
    }
  }
  return removed;
};

/** When a booking is anonymised or deleted: its photos and its call record (name, number) go. */
export const forgetBookingExtras = async (
  db: Firestore,
  store: PhotoStore,
  id: string,
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined,
): Promise<void> => {
  const anonymised = !!after?.anonymisedAt && !before?.anonymisedAt;
  if (!anonymised && after) return;
  if (Array.isArray(before?.photos) && before.photos.length > 0) await deletePhotosFor(store, [id]);
  if (before?.callStatus) await db.doc(`calls/${id}`).delete();
  if (after && (after.photos || after.hair || after.hairPicks)) {
    await db.doc(`bookings/${id}`).update({
      photos: FieldValue.delete(),
      photoToken: FieldValue.delete(),
      hair: FieldValue.delete(),
      hairPicks: FieldValue.delete(),
    });
  }
};

/** Daily: deletes photos older than the retention period and drops them from their booking. */
export const purgeOldPhotosCore = async (db: Firestore, store: PhotoStore, now: number): Promise<number> => {
  const cutoff = now - PHOTO_RETENTION_DAYS * 86_400_000;
  let removed = 0;
  for (const file of await store.list("client-photos/")) {
    if (file.createdAt > cutoff) continue;
    await store.remove(file.path);
    removed += 1;
    const [, bookingId, fileName] = file.path.split("/");
    const ref = db.doc(`bookings/${bookingId}`);
    if ((await ref.get()).exists) await ref.update({ photos: FieldValue.arrayRemove(fileName.replace(/\.jpg$/, "")) });
  }
  return removed;
};
