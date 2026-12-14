// photoApi.ts
// The browser's side of the photo functions (functions/src/photos.ts). Storage itself is
// closed to browsers.

import { httpsCallable } from "firebase/functions";
import { functions } from "./firebase";
import type { PhotoSlotId } from "./photos";

export const uploadBookingPhoto = async (
  bookingId: string,
  token: string,
  slot: PhotoSlotId,
  index: number,
  data: string,
): Promise<void> => {
  await httpsCallable(functions, "uploadBookingPhoto")({ bookingId, token, slot, index, data });
};

export const getBookingPhotos = async (bookingId: string): Promise<{ name: string; dataUrl: string }[]> =>
  (await httpsCallable<{ bookingId: string }, { photos: { name: string; dataUrl: string }[] }>(functions, "getBookingPhotos")({ bookingId }))
    .data.photos;
