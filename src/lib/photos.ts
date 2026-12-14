// photos.ts
// Clients' own hair photos (Phase C): the owner's slots and the limits. Pure and
// dependency-free, so the booking form, Manage and the functions share it.
//
// Photos are prepared on the client's phone (resized, location data dropped, face covered if
// asked) and sent only after the booking request is accepted. The browser never reads or
// writes Storage: uploading and viewing both go through functions (functions/src/photos.ts).

export const PHOTO_SLOTS = ["current", "desired"] as const;
export type PhotoSlotId = (typeof PHOTO_SLOTS)[number];

export const MAX_PHOTOS_PER_SLOT = 2;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_RETENTION_DAYS = 365;
export const PHOTO_TOKEN_MINUTES = 60;
export const MAX_SLOT_LABEL = 60;
export const MAX_SLOT_GUIDE = 800;

export interface PhotoSlot {
  enabled: boolean;
  label: string;
  guide: string;
  /** the owner's example picture */
  imageUrl?: string;
}

export interface PhotoSettings {
  /** off until the owner switches it on */
  enabled: boolean;
  slots: Record<PhotoSlotId, PhotoSlot>;
}

export const DEFAULT_PHOTO_SETTINGS: PhotoSettings = {
  enabled: false,
  slots: {
    current: {
      enabled: true,
      label: "Your hair now",
      guide:
        "Use daylight near a window, with no flash or filters.\nHair dry and down, no hat or clips.\nShow your roots and your ends if you have colour.\nYou do not need to show your face.",
    },
    desired: {
      enabled: true,
      label: "The hair you want",
      guide:
        "Choose clear photos that show the colour and the length or curl you like.\nPhotos from the internet are fine.\nThis is a guide only: the result depends on your hair.",
    },
  },
};

export const PHOTO_CONSENT_LINE = "Your photos are only seen by our staff and are deleted after 12 months.";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

const slotFrom = (raw: unknown, seed: PhotoSlot): PhotoSlot => {
  if (!isRecord(raw)) return seed;
  const text = (v: unknown, fallback: string, max: number) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, max) : fallback;
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : seed.enabled,
    label: text(raw.label, seed.label, MAX_SLOT_LABEL),
    guide: text(raw.guide, seed.guide, MAX_SLOT_GUIDE),
    ...(typeof raw.imageUrl === "string" && /^https:\/\//.test(raw.imageUrl) ? { imageUrl: raw.imageUrl } : {}),
  };
};

/** What is stored (salonSettings/photoSettings), with anything missing replaced by the seed. */
export const photoSettingsFrom = (raw: unknown): PhotoSettings => {
  const d = isRecord(raw) ? raw : {};
  const slots = isRecord(d.slots) ? d.slots : {};
  return {
    enabled: d.enabled === true,
    slots: {
      current: slotFrom(slots.current, DEFAULT_PHOTO_SETTINGS.slots.current),
      desired: slotFrom(slots.desired, DEFAULT_PHOTO_SETTINGS.slots.desired),
    },
  };
};

/** A stored photo's name, "current-0"; null when the slot or number is not allowed. */
export const photoName = (slot: unknown, index: unknown): string | null =>
  PHOTO_SLOTS.includes(slot as PhotoSlotId) &&
  typeof index === "number" &&
  Number.isInteger(index) &&
  index >= 0 &&
  index < MAX_PHOTOS_PER_SLOT
    ? `${slot as PhotoSlotId}-${index}`
    : null;

export const photoPath = (bookingId: string, name: string): string => `client-photos/${bookingId}/${name}.jpg`;

/** A JPEG starts FF D8 FF, whatever the sender says it is. */
export const isJpeg = (bytes: ArrayLike<number>): boolean =>
  bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
