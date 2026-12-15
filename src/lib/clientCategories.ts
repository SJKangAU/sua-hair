// clientCategories.ts
// The three client badges (DEC-083): Loyal, Lapsed and High spender. Pure, so the app, the
// Cloud Functions and the tests share one definition, and "today" is passed in (the salon's
// date from businessTime), never read from the clock.
//
//   visit         the same as everywhere else (clients.ts isVisit): completed, arrived,
//                 in service, or confirmed and dated today or earlier
//   Loyal         at least `loyalVisits` visits in the last `loyalMonths` months
//   Lapsed        no visit for more than `lapsedDays` days, and at least `lapsedMinVisits`
//                 visits before that (so someone seen once is not "lapsed", just gone)
//   High spender  at least `highSpendAmount` dollars spent in the last `highSpendMonths` months
//
// A window of N months counts the days after (today minus N months) up to today, so a
// visit exactly N months ago is just outside it. A client can have any number of badges.
// The owner edits the numbers in Manage (privateSettings/clientCategories).

import { daysBetweenDates, isValidDateString } from "./businessTime";

export type ClientCategory = "loyal" | "lapsed" | "highSpender";

export const CLIENT_CATEGORIES: readonly ClientCategory[] = ["loyal", "lapsed", "highSpender"];

export const CATEGORY_LABELS: Record<ClientCategory, string> = {
  loyal: "Loyal",
  lapsed: "Lapsed",
  highSpender: "High spender",
};

// High spender is the one badge a stylist never sees: it would tell them what the client spends
export const STYLIST_VISIBLE_CATEGORIES: readonly ClientCategory[] = ["loyal", "lapsed"];

export interface CategoryThresholds {
  loyalVisits: number;
  loyalMonths: number;
  lapsedDays: number;
  lapsedMinVisits: number;
  highSpendAmount: number; // dollars
  highSpendMonths: number;
}

export const DEFAULT_CATEGORY_THRESHOLDS: CategoryThresholds = {
  loyalVisits: 5,
  loyalMonths: 12,
  lapsedDays: 120,
  lapsedMinVisits: 2,
  highSpendAmount: 1000,
  highSpendMonths: 12,
};

// Each limit keeps the numbers sensible (and the rules' bounds the same as these)
export const CATEGORY_LIMITS: Record<keyof CategoryThresholds, { min: number; max: number; label: string }> = {
  loyalVisits: { min: 1, max: 100, label: "Loyal: number of visits" },
  loyalMonths: { min: 1, max: 60, label: "Loyal: within how many months" },
  lapsedDays: { min: 7, max: 1825, label: "Lapsed: days since the last visit" },
  lapsedMinVisits: { min: 1, max: 100, label: "Lapsed: earlier visits needed" },
  highSpendAmount: { min: 1, max: 1000000, label: "High spender: dollars spent" },
  highSpendMonths: { min: 1, max: 60, label: "High spender: within how many months" },
};

const KEYS = Object.keys(CATEGORY_LIMITS) as (keyof CategoryThresholds)[];

export const thresholdProblems = (t: CategoryThresholds): string[] => {
  const out: string[] = [];
  for (const k of KEYS) {
    const { min, max, label } = CATEGORY_LIMITS[k];
    const v = t[k];
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
      out.push(`${label} must be between ${min} and ${max}.`);
    } else if (k !== "highSpendAmount" && !Number.isInteger(v)) {
      out.push(`${label} must be a whole number.`);
    }
  }
  return out;
};

// What is stored (or nothing / something odd) -> thresholds that are always usable: a missing or
// invalid value falls back to its default, so a bad document can never switch badges off by accident
export const effectiveThresholds = (raw: unknown): CategoryThresholds => {
  const data = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const out = { ...DEFAULT_CATEGORY_THRESHOLDS };
  for (const k of KEYS) {
    const v = data[k];
    const { min, max } = CATEGORY_LIMITS[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max) out[k] = v;
  }
  return out;
};

// "2026-03-31" + -1 month -> "2026-02-28" (the day is kept inside the shorter month)
export const addMonthsToDate = (date: string, months: number): string => {
  if (!isValidDateString(date)) return date;
  const [y, m, d] = date.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12; // 0-11
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

export interface CategoryVisit {
  date: string; // YYYY-MM-DD
  price: number; // dollars
}

// The badges for one client, from their visits (already filtered to visits) as of `today`
export const computeCategories = (
  visits: CategoryVisit[],
  today: string,
  thresholds: CategoryThresholds = DEFAULT_CATEGORY_THRESHOLDS,
): ClientCategory[] => {
  const past = visits.filter((v) => v.date <= today);
  if (past.length === 0) return [];
  const out: ClientCategory[] = [];

  const since = (months: number) => addMonthsToDate(today, -months);
  const loyalFrom = since(thresholds.loyalMonths);
  const loyalCount = past.filter((v) => v.date > loyalFrom).length;
  if (loyalCount >= thresholds.loyalVisits) out.push("loyal");

  const lastVisit = past.reduce((latest, v) => (v.date > latest ? v.date : latest), "");
  const quietFor = daysBetweenDates(lastVisit, today);
  if (quietFor > thresholds.lapsedDays && past.length >= thresholds.lapsedMinVisits) out.push("lapsed");

  const spendFrom = since(thresholds.highSpendMonths);
  const spend = past.filter((v) => v.date > spendFrom).reduce((n, v) => n + (v.price || 0), 0);
  if (Math.round(spend * 100) / 100 >= thresholds.highSpendAmount) out.push("highSpender");

  return out;
};

// The badges a stylist may see
export const stylistCategories = (categories: readonly ClientCategory[] | undefined): ClientCategory[] =>
  (categories ?? []).filter((c) => STYLIST_VISIBLE_CATEGORIES.includes(c));

// Used by the directory filter: does a client (with stored categories) have this badge?
export const hasCategory = (categories: readonly string[] | undefined, c: ClientCategory): boolean =>
  !!categories && categories.includes(c);

// (kept for callers that want the cut-off date itself, e.g. tests and the directory)
export const windowStart = (today: string, months: number): string => addMonthsToDate(today, -months);
