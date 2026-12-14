// firstAvailable.ts
// The first free appointment for each stylist, for the chosen services: shown on the
// stylist tiles on the booking page ("Next: Tue 16 Dec, 10:30 AM") and used to pick the
// slot when a tile is tapped. Pure (no Firestore, no clock): the caller fetches the
// slotBlocks for the search window and passes the first bookable date in, so it is
// unit-testable under any time zone (DEC-034).

import { generateSlots, isSalonClosed } from "./scheduling";
import { addDays } from "./dates";
import type { Phase, SalonSettings, SlotBlock, StylistWeeklyHours } from "../types";

export const SEARCH_DAYS = 14;

export interface FirstSlot {
  date: string; // YYYY-MM-DD
  time: string; // e.g. "10:30 AM", as generateSlots returns it
}

export interface FirstAvailableInput {
  stylistIds: readonly string[];
  /** first date a customer may book (getMinBookableDate()) */
  windowStart: string;
  totalTime: number;
  activeTime: number;
  phases?: Phase[];
  bookings: SlotBlock[];
  settings?: SalonSettings;
  /** each stylist's own working hours (missing = the salon's hours) */
  stylistHours?: Record<string, StylistWeeklyHours | undefined>;
  days?: number;
}

/**
 * Each stylist's first free slot within the window (stylists with none are left out),
 * plus `any`: the earliest of them all (ties go to the earlier stylist in the list).
 */
export const firstAvailableByStylist = (
  input: FirstAvailableInput,
): { byStylist: Record<string, FirstSlot>; any: (FirstSlot & { stylistId: string }) | null } => {
  const { stylistIds, windowStart, totalTime, activeTime, phases, bookings, settings, stylistHours } = input;
  const days = input.days ?? SEARCH_DAYS;
  const byStylist: Record<string, FirstSlot> = {};
  let any: (FirstSlot & { stylistId: string }) | null = null;

  for (const id of stylistIds) {
    for (let i = 0; i < days; i++) {
      const date = addDays(windowStart, i);
      if (isSalonClosed(date, settings)) continue;
      const first = generateSlots(date, id, totalTime, activeTime, bookings, settings, stylistHours?.[id], phases).find(
        (s) => s.available,
      );
      if (!first) continue;
      byStylist[id] = { date, time: first.time };
      break;
    }
  }

  // "Any" = earliest across stylists; slots are in time order within a day, so compare
  // the date first, then the clock time.
  for (const id of stylistIds) {
    const s = byStylist[id];
    if (!s) continue;
    if (!any || s.date < any.date || (s.date === any.date && minutes(s.time) < minutes(any.time))) {
      any = { ...s, stylistId: id };
    }
  }
  return { byStylist, any };
};

/** "10:30 AM" -> minutes from midnight (for ordering only). */
const minutes = (t: string): number => {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(t.trim());
  if (!m) return 0;
  const h = (Number(m[1]) % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0);
  return h * 60 + Number(m[2]);
};
