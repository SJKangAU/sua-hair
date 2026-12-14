// The client photo rules (src/lib/photos.ts): the owner's slots and what may be stored.
import { describe, expect, it } from "vitest";
import { DEFAULT_PHOTO_SETTINGS, isJpeg, photoName, photoSettingsFrom } from "../../src/lib/photos";

describe("photoSettingsFrom", () => {
  it("is off until the owner switches it on", () => {
    expect(photoSettingsFrom(undefined)).toEqual(DEFAULT_PHOTO_SETTINGS);
    expect(photoSettingsFrom({ enabled: "yes" }).enabled).toBe(false);
  });

  it("keeps the owner's words and drops a picture address that is not https", () => {
    const s = photoSettingsFrom({ enabled: true, slots: { current: { label: "Now", guide: "", imageUrl: "data:x" } } });
    expect(s.enabled).toBe(true);
    expect(s.slots.current).toEqual({ enabled: true, label: "Now", guide: DEFAULT_PHOTO_SETTINGS.slots.current.guide });
    expect(s.slots.desired).toEqual(DEFAULT_PHOTO_SETTINGS.slots.desired);
  });
});

describe("photoName", () => {
  it("allows two photos in each of the two slots, and nothing else", () => {
    expect(photoName("current", 0)).toBe("current-0");
    expect(photoName("desired", 1)).toBe("desired-1");
    for (const [slot, index] of [["current", 2], ["current", -1], ["current", 0.5], ["other", 0], ["../x", 0], ["current", "0"]]) {
      expect(photoName(slot, index)).toBeNull();
    }
  });
});

describe("isJpeg", () => {
  it("looks at the bytes, not at what they claim to be", () => {
    expect(isJpeg([0xff, 0xd8, 0xff, 0xe0])).toBe(true);
    expect(isJpeg([0x89, 0x50, 0x4e, 0x47])).toBe(false);
    expect(isJpeg([])).toBe(false);
  });
});
