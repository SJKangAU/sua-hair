// tests/unit/firstAvailable.test.ts
// First free slot per stylist (the "Next: ..." on the stylist tiles). Pure, no emulator.
import { describe, expect, it } from "vitest";
import { firstAvailableByStylist } from "../../src/lib/firstAvailable";
import type { SalonSettings, SlotBlock } from "../../src/types";

const openDay = { isOpen: true, open: 10, close: 18 };
const settings: SalonSettings = {
  weeklySchedule: {
    sun: openDay,
    mon: { isOpen: false, open: 10, close: 18 },
    tue: openDay,
    wed: openDay,
    thu: openDay,
    fri: openDay,
    sat: openDay,
  },
  dateOverrides: {},
} as SalonSettings;

const block = (o: Partial<SlotBlock>): SlotBlock => ({
  id: "b",
  stylistId: "a",
  date: "2026-08-05", // Wednesday
  time: "10:00 AM",
  activeTime: 60,
  restTime: 0,
  totalTime: 60,
  status: "confirmed",
  ...o,
});

const base = { windowStart: "2026-08-05", totalTime: 60, activeTime: 60, settings };

describe("firstAvailableByStylist", () => {
  it("gives each stylist their own first slot and the earliest overall as 'any'", () => {
    const r = firstAvailableByStylist({
      ...base,
      stylistIds: ["a", "b"],
      bookings: [block({ stylistId: "a", time: "10:00 AM", totalTime: 120, activeTime: 120 })],
    });
    expect(r.byStylist.b).toEqual({ date: "2026-08-05", time: "10:00 AM" });
    expect(r.byStylist.a.date).toBe("2026-08-05");
    expect(r.byStylist.a.time).not.toBe("10:00 AM");
    expect(r.any).toMatchObject({ stylistId: "b", date: "2026-08-05", time: "10:00 AM" });
  });

  it("moves to the next open day when a stylist is full, skipping closed Mondays", () => {
    const full: SlotBlock[] = [
      block({ id: "1", stylistId: "a", date: "2026-08-08", time: "10:00 AM", totalTime: 480, activeTime: 480 }),
    ];
    const r = firstAvailableByStylist({ ...base, windowStart: "2026-08-08", stylistIds: ["a"], bookings: full });
    expect(r.byStylist.a.date).toBe("2026-08-09"); // Sunday: Saturday is full
    const monday = firstAvailableByStylist({
      ...base,
      windowStart: "2026-08-10", // a Monday, closed
      stylistIds: ["a"],
      bookings: [],
    });
    expect(monday.byStylist.a.date).toBe("2026-08-11");
  });

  it("respects a stylist's own working hours, so a tile never advertises a time they are not in", () => {
    const off = { isWorking: false, start: 10, end: 18 };
    const on = { isWorking: true, start: 10, end: 18 };
    const hours = { sun: off, mon: off, tue: off, wed: off, thu: on, fri: on, sat: on };
    const r = firstAvailableByStylist({
      ...base, // starts Wednesday 2026-08-05
      stylistIds: ["a", "b"],
      bookings: [],
      stylistHours: { a: hours },
    });
    expect(r.byStylist.a.date).toBe("2026-08-06"); // Thursday: not working Wednesday
    expect(r.byStylist.b.date).toBe("2026-08-05");
    expect(r.any?.stylistId).toBe("b");
  });

  it("leaves out a stylist with nothing in the window", () => {
    const r = firstAvailableByStylist({ ...base, stylistIds: ["a"], bookings: [], days: 0 });
    expect(r.byStylist).toEqual({});
    expect(r.any).toBeNull();
  });

  it("prefers the earlier time on the same day, then the earlier stylist in the list", () => {
    const r = firstAvailableByStylist({
      ...base,
      stylistIds: ["a", "b"],
      bookings: [block({ stylistId: "a", time: "10:00 AM", totalTime: 60, activeTime: 60 })],
    });
    expect(r.any?.stylistId).toBe("b");
    const tie = firstAvailableByStylist({ ...base, stylistIds: ["a", "b"], bookings: [] });
    expect(tie.any?.stylistId).toBe("a");
  });
});
