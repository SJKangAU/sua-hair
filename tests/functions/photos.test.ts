// tests/functions/photos.test.ts
// Client hair photos: who may add one and for how long, what is accepted, and that they are
// removed after a year or when the client is anonymised. Storage is kept in memory here.
import { beforeEach, describe, expect, it } from "vitest";
import { createBookingRequestCore } from "../../functions/src/bookingCommands";
import { CommandError } from "../../functions/src/commandErrors";
import {
  bookingPhotosCore,
  forgetBookingExtras,
  purgeOldPhotosCore,
  uploadPhotoCore,
  type PhotoStore,
} from "../../functions/src/photos";
import { adminDb, resetEmulators } from "./adminEnv";
import { NOW, request, seedSalon } from "./fixtures";

const db = adminDb();
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
const files = new Map<string, { bytes: Buffer; createdAt: number }>();
let clock = NOW;
const store: PhotoStore = {
  save: async (path, bytes) => void files.set(path, { bytes, createdAt: clock }),
  read: async (path) => files.get(path)?.bytes ?? null,
  remove: async (path) => void files.delete(path),
  list: async (prefix) =>
    [...files].filter(([p]) => p.startsWith(prefix)).map(([path, f]) => ({ path, createdAt: f.createdAt })),
};

const bookingOf = async (id: string) => (await db.doc(`bookings/${id}`).get()).data()!;
const codeOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
  } catch (err) {
    expect(err).toBeInstanceOf(CommandError);
    return (err as CommandError).code;
  }
  throw new Error("expected a refusal");
};

const hair = { current: { picks: { history: ["never"] } } };
const book = async (extra: Record<string, unknown> = {}) => {
  const r = await createBookingRequestCore(db, request({ serviceIds: ["colour"], hair, withPhotos: true, ...extra }), { now: NOW });
  return { id: r.bookingId, token: r.photoUpload?.token as string };
};
const upload = (id: string, token: string, extra: Record<string, unknown> = {}, now = NOW) =>
  uploadPhotoCore(db, store, { bookingId: id, token, slot: "current", index: 0, data: JPEG, ...extra }, { now });

beforeEach(async () => {
  files.clear();
  clock = NOW;
  await resetEmulators();
  await seedSalon(db);
  await db.doc("services/colour").update({ askHairDetails: true, category: "colour" });
  await db.doc("salonSettings/photoSettings").set({ enabled: true });
});

describe("who is offered an upload", () => {
  it("only a colour or perm request with photos, while the owner has them on", async () => {
    expect((await book()).token).toBeTruthy();
    expect((await book({ withPhotos: false, time: "12:00 PM" })).token).toBeUndefined();
    expect((await book({ serviceIds: ["mens-cut"], time: "2:00 PM" })).token).toBeUndefined();
    await db.doc("salonSettings/photoSettings").set({ enabled: false });
    expect((await book({ time: "3:00 PM" })).token).toBeUndefined();
  });
});

describe("uploadPhoto", () => {
  it("stores the file under the booking, replacing the same slot and number", async () => {
    const { id, token } = await book();
    await upload(id, token);
    await upload(id, token);
    await upload(id, token, { slot: "desired", index: 1 });
    expect([...files.keys()]).toEqual([`client-photos/${id}/current-0.jpg`, `client-photos/${id}/desired-1.jpg`]);
    expect((await bookingOf(id)).photos).toEqual(["current-0", "desired-1"]);
    const { photos } = await bookingPhotosCore(db, store, { bookingId: id });
    expect(photos.map((p) => p.name)).toEqual(["current-0", "desired-1"]);
    expect(photos[0].dataUrl).toBe(`data:image/jpeg;base64,${JPEG}`);
  });

  it("refuses a wrong token, a late one, a third photo and anything that is not a JPEG", async () => {
    const { id, token } = await book();
    expect(await codeOf(upload(id, "guess"))).toBe("not-found");
    expect(await codeOf(upload(id, token, {}, NOW + 61 * 60_000))).toBe("precondition");
    expect(await codeOf(upload(id, token, { index: 2 }))).toBe("invalid");
    expect(await codeOf(upload(id, token, { data: Buffer.from("<svg/>").toString("base64") }))).toBe("invalid");
    expect(await codeOf(upload(id, token, { data: "A".repeat(8 * 1024 * 1024) }))).toBe("invalid");
    expect(files.size).toBe(0);
  });

  it("refuses once the request is cancelled", async () => {
    const { id, token } = await book();
    await db.doc(`bookings/${id}`).update({ status: "cancelled" });
    expect(await codeOf(upload(id, token))).toBe("precondition");
  });
});

describe("removing photos", () => {
  it("deletes them after twelve months and takes them off the booking", async () => {
    const { id, token } = await book();
    await upload(id, token);
    expect(await purgeOldPhotosCore(db, store, NOW + 364 * 86_400_000)).toBe(0);
    expect(await purgeOldPhotosCore(db, store, NOW + 366 * 86_400_000)).toBe(1);
    expect(files.size).toBe(0);
    expect((await bookingOf(id)).photos).toEqual([]);
  });

  it("an anonymised booking loses its photos, hair answers and call record", async () => {
    const { id, token } = await book();
    await upload(id, token);
    await db.doc(`calls/${id}`).set({ customerName: "Jane Citizen" });
    const before = { ...(await bookingOf(id)), callStatus: "needed" };
    await db.doc(`bookings/${id}`).update({ anonymisedAt: new Date(NOW).toISOString() });
    await forgetBookingExtras(db, store, id, before, await bookingOf(id));
    expect(files.size).toBe(0);
    expect((await db.doc(`calls/${id}`).get()).exists).toBe(false);
    expect(await bookingOf(id)).not.toHaveProperty("photos");
    expect(await bookingOf(id)).not.toHaveProperty("hair");
  });

  it("leaves an ordinary update alone", async () => {
    const { id, token } = await book();
    await upload(id, token);
    const b = await bookingOf(id);
    await forgetBookingExtras(db, store, id, b, { ...b, status: "confirmed" });
    expect(files.size).toBe(1);
  });
});
