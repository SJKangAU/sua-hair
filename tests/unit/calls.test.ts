// The call-back rules (src/lib/calls.ts): the owner's settings, the times a client may choose
// and when the salon should ring by, all on the salon's clock (DEC-079, DEC-080).
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CALL_SETTINGS,
  callByInstant,
  callDays,
  callSettingsFrom,
  callUrgency,
  isOpenNow,
  nextOpening,
  parseCallPreference,
  windowsFor,
} from "../../src/lib/calls";
import { businessInstant } from "../../src/lib/businessTime";
import type { SalonSettings } from "../../src/types";

const at = (date: string, hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return businessInstant(date, h * 60 + m) as number;
};
const TUESDAY = "2026-12-15";
const SUNDAY = "2026-12-20";
const MONDAY = "2026-12-21"; // closed

const open = { isOpen: true, open: 10, close: 18 };
const salon: SalonSettings = {
  weeklySchedule: { sun: open, mon: { ...open, isOpen: false }, tue: open, wed: open, thu: open, fri: open, sat: open },
  dateOverrides: { "2026-12-25": { closed: true } },
};

describe("callSettingsFrom", () => {
  it("is the seed when nothing is stored, with a 15 minute target", () => {
    expect(callSettingsFrom(undefined)).toEqual(DEFAULT_CALL_SETTINGS);
    expect(DEFAULT_CALL_SETTINGS.targetMinutes).toBe(15);
  });

  it("keeps the owner's choices and replaces what is missing or wrong", () => {
    const s = callSettingsFrom({
      disclosure: { enabled: false, title: "  Hello  ", body: "", imageUrl: "javascript:alert(1)" },
      triggerServiceIds: ["colour", 7],
      targetMinutes: 1,
    });
    expect(s.disclosure).toEqual({ enabled: false, title: "Hello", body: DEFAULT_CALL_SETTINGS.disclosure.body });
    expect(s.triggerServiceIds).toEqual(["colour"]);
    expect(s.targetMinutes).toBe(15);
  });
});

describe.each([["with saved hours", salon], ["before any hours are saved", undefined]])("opening times %s", (_name, settings) => {
  it("is open inside trading hours only, and never on a Monday", () => {
    expect(isOpenNow(at(TUESDAY, "10:00"), settings)).toBe(true);
    expect(isOpenNow(at(TUESDAY, "09:59"), settings)).toBe(false);
    expect(isOpenNow(at(TUESDAY, "18:00"), settings)).toBe(false);
    expect(isOpenNow(at(MONDAY, "11:00"), settings)).toBe(false);
  });

  it("after Sunday closes, the next opening is Tuesday", () => {
    expect(nextOpening(at(SUNDAY, "19:00"), settings)).toEqual({ date: "2026-12-22", minutes: 600 });
  });
});

describe("windowsFor and callDays", () => {
  it("offers only the parts of today still ahead", () => {
    expect(windowsFor(TUESDAY, at(TUESDAY, "09:00"), salon)).toEqual(["morning", "afternoon", "late"]);
    expect(windowsFor(TUESDAY, at(TUESDAY, "13:00"), salon)).toEqual(["afternoon", "late"]);
    expect(windowsFor(TUESDAY, at(TUESDAY, "18:30"), salon)).toEqual([]);
    expect(windowsFor("2026-12-14", at(TUESDAY, "09:00"), salon)).toEqual([]);
  });

  it("skips closed days", () => {
    expect(callDays(at(SUNDAY, "19:00"), salon, 4)).toEqual(["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-26"]);
  });
});

describe("callByInstant", () => {
  it("asap is the target from now when open, and from the next opening when not", () => {
    expect(callByInstant({ key: "asap" }, at(TUESDAY, "11:00"), 15, salon)).toBe(at(TUESDAY, "11:15"));
    expect(callByInstant({ key: "asap" }, at(TUESDAY, "08:00"), 15, salon)).toBe(at(TUESDAY, "10:15"));
    expect(callByInstant({ key: "asap" }, at(SUNDAY, "20:00"), 15, salon)).toBe(at("2026-12-22", "10:15"));
  });

  it("'in about an hour' is only for while the salon is open", () => {
    expect(callByInstant({ key: "hour" }, at(TUESDAY, "11:00"), 15, salon)).toBe(at(TUESDAY, "12:00"));
    expect(callByInstant({ key: "hour" }, at(TUESDAY, "20:00"), 15, salon)).toBeNull();
  });

  it("a chosen window is rung by its end, and a closed or past one is refused", () => {
    const now = at(TUESDAY, "09:00");
    expect(callByInstant({ key: "window", date: SUNDAY, window: "afternoon" }, now, 15, salon)).toBe(at(SUNDAY, "16:00"));
    expect(callByInstant({ key: "window", date: MONDAY, window: "morning" }, now, 15, salon)).toBeNull();
    expect(callByInstant({ key: "window", date: "2026-12-14", window: "morning" }, now, 15, salon)).toBeNull();
  });

  it("keeps the salon's wall clock across the start of daylight saving", () => {
    // clocks go forward on Sunday 4 October 2026
    const now = at("2026-10-03", "19:00");
    expect(callByInstant({ key: "asap" }, now, 15, salon)).toBe(at("2026-10-04", "10:15"));
  });
});

describe("parseCallPreference", () => {
  it("takes only the three kinds of choice", () => {
    expect(parseCallPreference({ key: "asap", extra: 1 })).toEqual({ key: "asap" });
    expect(parseCallPreference({ key: "window", date: TUESDAY, window: "late" })).toEqual({ key: "window", date: TUESDAY, window: "late" });
    for (const bad of [null, {}, { key: "now" }, { key: "window", date: "tomorrow", window: "late" }, { key: "window", date: TUESDAY, window: "night" }]) {
      expect(parseCallPreference(bad)).toBeNull();
    }
  });
});

describe("callUrgency", () => {
  const created = at(TUESDAY, "11:00");
  const call = (status: "waiting" | "claimed") => ({
    status,
    createdAt: new Date(created).toISOString(),
    callByAt: new Date(created + 15 * 60_000).toISOString(),
  });

  it("turns amber near the time, and red when overdue or nobody has taken it", () => {
    expect(callUrgency(call("waiting"), created + 60_000)).toBe("normal");
    expect(callUrgency(call("claimed"), created + 11 * 60_000)).toBe("soon");
    expect(callUrgency(call("waiting"), created + 11 * 60_000)).toBe("late");
    expect(callUrgency(call("claimed"), created + 16 * 60_000)).toBe("late");
  });
});
