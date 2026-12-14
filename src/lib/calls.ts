// calls.ts
// The call-back request (Phase B): the owner's settings, the times a client can choose and
// when the salon should ring by. Pure and dependency-free, so the booking form, Manage and the
// booking functions share it (compiled into functions/ too). All times are the salon's clock.

import { addDaysToDate, businessDateOf, businessInstant } from "./businessTime";
import { getSalonHoursForDate, isSalonClosed } from "./scheduling";
import type { SalonSettings } from "../types";

export const DEFAULT_TARGET_MINUTES = 15;
/** an unclaimed call turns red and alerts again after this long */
export const UNCLAIMED_ALERT_MINUTES = 10;
export const MAX_CALL_ATTEMPTS = 2;
export const MAX_CALL_NOTE = 300;
export const MAX_POPUP_TITLE = 80;
export const MAX_POPUP_BODY = 800;
export const CALL_TOKEN_MINUTES = 60;

export interface PopupSettings {
  enabled: boolean;
  title: string;
  body: string;
  imageUrl?: string;
}

export interface CallSettings {
  /** shown straight after Send request */
  disclosure: PopupSettings;
  /** shown if the client leaves the call screen without choosing a time */
  unconfirmed: PopupSettings;
  /** services that always need a call (hair answers and colour consultations also can) */
  triggerServiceIds: string[];
  targetMinutes: number;
}

export const DEFAULT_CALL_SETTINGS: CallSettings = {
  disclosure: {
    enabled: true,
    title: "Please read before we call",
    body:
      "Colour and perm results depend on your hair's condition and history. Prices start from the amount shown and the final price is confirmed by your stylist. We will talk this through with you on the phone.",
  },
  unconfirmed: {
    enabled: true,
    title: "Your booking isn't confirmed yet",
    body:
      "Your appointment won't be booked until one of our team has phoned you to confirm your hair details and make sure your appointment is set up correctly. Please choose a time for us to call you, and keep your phone nearby.",
  },
  triggerServiceIds: [],
  targetMinutes: DEFAULT_TARGET_MINUTES,
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

const popupFrom = (raw: unknown, seed: PopupSettings): PopupSettings => {
  if (!isRecord(raw)) return seed;
  const text = (v: unknown, fallback: string, max: number) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, max) : fallback;
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : seed.enabled,
    title: text(raw.title, seed.title, MAX_POPUP_TITLE),
    body: text(raw.body, seed.body, MAX_POPUP_BODY),
    ...(typeof raw.imageUrl === "string" && /^https:\/\//.test(raw.imageUrl) ? { imageUrl: raw.imageUrl } : {}),
  };
};

/** What is stored (salonSettings/callSettings), with anything missing or wrong replaced by the seed. */
export const callSettingsFrom = (raw: unknown): CallSettings => {
  const d = isRecord(raw) ? raw : {};
  const target = d.targetMinutes;
  return {
    disclosure: popupFrom(d.disclosure, DEFAULT_CALL_SETTINGS.disclosure),
    unconfirmed: popupFrom(d.unconfirmed, DEFAULT_CALL_SETTINGS.unconfirmed),
    triggerServiceIds: Array.isArray(d.triggerServiceIds)
      ? d.triggerServiceIds.filter((x): x is string => typeof x === "string")
      : [],
    targetMinutes:
      typeof target === "number" && Number.isInteger(target) && target >= 5 && target <= 240
        ? target
        : DEFAULT_TARGET_MINUTES,
  };
};

// ── When should we call you? ─────────────────────────────────────────────────

export type CallWindow = "morning" | "afternoon" | "late";

export const CALL_WINDOWS: Record<CallWindow, { label: string; from: number; to: number }> = {
  morning: { label: "Morning", from: 10 * 60, to: 12 * 60 },
  afternoon: { label: "Afternoon", from: 12 * 60, to: 16 * 60 },
  late: { label: "Late", from: 16 * 60, to: 18 * 60 },
};

export type CallPreference =
  | { key: "asap" }
  | { key: "hour" }
  | { key: "window"; date: string; window: CallWindow };

/** the salon's hours for a date in minutes past midnight (they are stored in hours) */
const hoursOf = (date: string, settings?: SalonSettings): { open: number; close: number } | null => {
  const h = isSalonClosed(date, settings) ? null : getSalonHoursForDate(date, settings);
  return h ? { open: h.open * 60, close: h.close * 60 } : null;
};

const minutesNow = (now: number, date: string): number => {
  const start = businessInstant(date, 0) ?? now;
  return Math.floor((now - start) / 60_000);
};

export const isOpenNow = (now: number, settings?: SalonSettings): boolean => {
  const today = businessDateOf(now);
  const hours = hoursOf(today, settings);
  if (!hours) return false;
  const m = minutesNow(now, today);
  return m >= hours.open && m < hours.close;
};

/** The next moment the salon is open: now, if it is. */
export const nextOpening = (now: number, settings?: SalonSettings): { date: string; minutes: number } | null => {
  let date = businessDateOf(now);
  for (let i = 0; i < 60; i += 1, date = addDaysToDate(date, 1)) {
    const hours = hoursOf(date, settings);
    if (!hours) continue;
    if (i === 0) {
      const m = minutesNow(now, date);
      if (m >= hours.close) continue;
      return { date, minutes: Math.max(m, hours.open) };
    }
    return { date, minutes: hours.open };
  }
  return null;
};

/** The parts of a day that are still ahead and inside opening hours. */
export const windowsFor = (date: string, now: number, settings?: SalonSettings): CallWindow[] => {
  const hours = hoursOf(date, settings);
  const today = businessDateOf(now);
  if (!hours || date < today) return [];
  const after = date === today ? minutesNow(now, date) : 0;
  return (Object.keys(CALL_WINDOWS) as CallWindow[]).filter((w) => {
    const from = Math.max(CALL_WINDOWS[w].from, hours.open);
    const to = Math.min(CALL_WINDOWS[w].to, hours.close);
    return to > from && to > after;
  });
};

/** The next `count` days the salon can still ring on. */
export const callDays = (now: number, settings?: SalonSettings, count = 14): string[] => {
  const days: string[] = [];
  let date = businessDateOf(now);
  for (let i = 0; i < 60 && days.length < count; i += 1, date = addDaysToDate(date, 1)) {
    if (windowsFor(date, now, settings).length > 0) days.push(date);
  }
  return days;
};

/** The window matching the "best time to ring" answered in the colour questions. */
export const windowForCallTime = (callTime: string | undefined): CallWindow | undefined =>
  callTime === "morning" || callTime === "afternoon" ? callTime : callTime === "evening" ? "late" : undefined;

/** The first day the salon can still ring in that part of the day. */
export const firstDayFor = (window: CallWindow, now: number, settings?: SalonSettings): string | undefined =>
  callDays(now, settings).find((d) => windowsFor(d, now, settings).includes(window));

/** When the salon should have rung by (epoch ms), or null when the choice is not possible. */
export const callByInstant = (
  pref: CallPreference,
  now: number,
  targetMinutes: number,
  settings?: SalonSettings,
): number | null => {
  if (pref.key === "window") {
    if (!windowsFor(pref.date, now, settings).includes(pref.window)) return null;
    const hours = hoursOf(pref.date, settings);
    if (!hours) return null;
    return businessInstant(pref.date, Math.min(CALL_WINDOWS[pref.window].to, hours.close));
  }
  if (pref.key === "hour") {
    return isOpenNow(now, settings) ? now + 60 * 60_000 : null;
  }
  const open = nextOpening(now, settings);
  if (!open) return null;
  const from = isOpenNow(now, settings) ? now : businessInstant(open.date, open.minutes);
  return from === null ? null : from + targetMinutes * 60_000;
};

/** A preference as sent by the booking page, or null when it is not one. */
export const parseCallPreference = (raw: unknown): CallPreference | null => {
  if (!isRecord(raw)) return null;
  if (raw.key === "asap" || raw.key === "hour") return { key: raw.key };
  if (
    raw.key === "window" &&
    typeof raw.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.date) &&
    typeof raw.window === "string" &&
    raw.window in CALL_WINDOWS
  ) {
    return { key: "window", date: raw.date, window: raw.window as CallWindow };
  }
  return null;
};

export const preferenceLabel = (pref: CallPreference): string =>
  pref.key === "asap"
    ? "As soon as possible"
    : pref.key === "hour"
      ? "In about 1 hour"
      : `${pref.date}, ${CALL_WINDOWS[pref.window].label.toLowerCase()}`;

// ── The stored call (calls/{bookingId}; staff read, functions write) ─────────

export type CallState = "waiting" | "claimed" | "unreachable" | "done" | "closed";
export type CallOutcome = "confirmed" | "changes" | "no_answer" | "cancelled";

export interface CallRecord {
  id: string;
  status: CallState;
  customerName: string;
  customerPhone: string;
  services: string;
  hairLine?: string;
  date: string;
  time: string;
  stylistName: string;
  preference: CallPreference;
  /** true when the client did not choose a time */
  preferenceDefaulted: boolean;
  note?: string;
  callByAt: string;
  createdAt: string;
  attempts: number;
  claimedBy?: string;
  claimedByName?: string;
  claimedAt?: string;
  outcome?: CallOutcome;
  outcomeNote?: string;
}

/** How pressing a call is, for its colour. */
export const callUrgency = (c: Pick<CallRecord, "status" | "callByAt" | "createdAt">, now: number): "normal" | "soon" | "late" => {
  const by = Date.parse(c.callByAt);
  if (now > by) return "late";
  const unclaimedFor = now - Date.parse(c.createdAt);
  if (c.status === "waiting" && unclaimedFor > UNCLAIMED_ALERT_MINUTES * 60_000 && by - now < 60 * 60_000) return "late";
  return by - now <= 5 * 60_000 ? "soon" : "normal";
};
