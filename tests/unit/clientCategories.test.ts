import { describe, expect, it } from "vitest";
import {
  DEFAULT_CATEGORY_THRESHOLDS,
  addMonthsToDate,
  computeCategories,
  effectiveThresholds,
  stylistCategories,
  thresholdProblems,
} from "../../src/lib/clientCategories";
import { buildClient, clientCardOf } from "../../src/lib/clients";
import { normaliseMobile } from "../../src/lib/clientImport";
import { phoneQueryDigits } from "../../src/lib/phoneSearch";
import { validatePhone } from "../../src/lib/validation";

const TODAY = "2026-11-07";
const visit = (date: string, price = 100) => ({ date, price });
// n visits spread over the last few months (all inside the 12-month window)
const spread = (n: number, price = 100) =>
  Array.from({ length: n }, (_, i) => visit(`2026-0${1 + i}-15`, price));

describe("addMonthsToDate", () => {
  it("moves by whole months and keeps the day inside a shorter month", () => {
    expect(addMonthsToDate("2026-11-07", -12)).toBe("2025-11-07");
    expect(addMonthsToDate("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonthsToDate("2024-03-31", -1)).toBe("2024-02-29");
    expect(addMonthsToDate("2026-01-15", -2)).toBe("2025-11-15");
    expect(addMonthsToDate("2026-12-31", 2)).toBe("2027-02-28");
  });
});

describe("Loyal: 5 or more visits in the last 12 months", () => {
  it("is exactly 5", () => {
    const four = spread(4);
    expect(computeCategories(four, TODAY)).not.toContain("loyal");
    expect(computeCategories(spread(5), TODAY)).toContain("loyal");
  });
  it("ignores visits outside the window (a visit exactly 12 months ago is outside)", () => {
    const inside = [visit("2026-01-01"), visit("2026-02-01"), visit("2026-03-01"), visit("2026-04-01")];
    // 4 inside the window plus one exactly 12 months ago and one older: still 4
    expect(computeCategories([...inside, visit("2025-11-07"), visit("2025-11-06")], TODAY)).not.toContain("loyal");
    // the day after the boundary is inside
    expect(computeCategories([...inside, visit("2025-11-08")], TODAY)).toContain("loyal");
  });
  it("does not count a visit dated after today", () => {
    const visits = [...spread(4), visit("2026-11-08")];
    expect(computeCategories(visits, TODAY)).not.toContain("loyal");
  });
});

describe("Lapsed: no visit for over 120 days and at least 2 visits", () => {
  const last = (days: number) => {
    const d = new Date(Date.UTC(2026, 10, 7) - days * 86400000).toISOString().slice(0, 10);
    return d;
  };
  it("is more than 120 days (120 exactly is not lapsed)", () => {
    const earlier = visit("2025-01-01");
    expect(computeCategories([earlier, visit(last(120))], TODAY)).not.toContain("lapsed");
    expect(computeCategories([earlier, visit(last(121))], TODAY)).toContain("lapsed");
  });
  it("needs at least 2 visits: someone seen once is not lapsed", () => {
    expect(computeCategories([visit(last(300))], TODAY)).not.toContain("lapsed");
    expect(computeCategories([visit(last(400)), visit(last(300))], TODAY)).toContain("lapsed");
  });
  it("a client with no visits has no badges", () => {
    expect(computeCategories([], TODAY)).toEqual([]);
  });
});

describe("High spender: $1000 or more in the last 12 months", () => {
  it("is exactly the amount, counting only the window", () => {
    expect(computeCategories([visit("2026-05-01", 999.99)], TODAY)).not.toContain("highSpender");
    expect(computeCategories([visit("2026-05-01", 1000)], TODAY)).toContain("highSpender");
    expect(computeCategories([visit("2026-05-01", 600), visit("2026-06-01", 400)], TODAY)).toContain("highSpender");
    // spend outside the window does not count
    expect(computeCategories([visit("2025-01-01", 5000), visit("2026-05-01", 100)], TODAY)).not.toContain("highSpender");
  });
});

describe("a client can have more than one badge", () => {
  it("is Loyal and a High spender together", () => {
    const visits = ["2026-07-10", "2026-08-10", "2026-09-10", "2026-10-10", "2026-11-01"].map((d) => visit(d, 250));
    expect(computeCategories(visits, TODAY)).toEqual(["loyal", "highSpender"]);
  });
  it("is Loyal and Lapsed together when they came often long ago", () => {
    const visits = [visit("2026-01-01"), visit("2026-01-10"), visit("2026-02-01"), visit("2026-02-10"), visit("2026-03-01")];
    expect(computeCategories(visits, TODAY)).toEqual(["loyal", "lapsed"]);
  });
});

describe("the thresholds are editable", () => {
  it("uses the owner's numbers", () => {
    const t = { ...DEFAULT_CATEGORY_THRESHOLDS, loyalVisits: 2, highSpendAmount: 150, lapsedDays: 30 };
    const visits = [visit("2026-01-01", 100), visit("2026-02-01", 100)];
    expect(computeCategories(visits, TODAY, t)).toEqual(["loyal", "lapsed", "highSpender"]);
  });
  it("falls back to the defaults for anything missing or out of range", () => {
    expect(effectiveThresholds(undefined)).toEqual(DEFAULT_CATEGORY_THRESHOLDS);
    expect(effectiveThresholds({ loyalVisits: 0, highSpendAmount: "lots", lapsedDays: 90 })).toEqual({
      ...DEFAULT_CATEGORY_THRESHOLDS,
      lapsedDays: 90,
    });
  });
  it("reports values the owner cannot save", () => {
    expect(thresholdProblems(DEFAULT_CATEGORY_THRESHOLDS)).toEqual([]);
    expect(thresholdProblems({ ...DEFAULT_CATEGORY_THRESHOLDS, loyalVisits: 0 })).toHaveLength(1);
    expect(thresholdProblems({ ...DEFAULT_CATEGORY_THRESHOLDS, loyalMonths: 2.5 })).toHaveLength(1);
    expect(thresholdProblems({ ...DEFAULT_CATEGORY_THRESHOLDS, highSpendAmount: 1200.5 })).toEqual([]);
  });
});

describe("a stylist never sees High spender", () => {
  it("drops it from the list and from the card", () => {
    expect(stylistCategories(["loyal", "highSpender", "lapsed"])).toEqual(["loyal", "lapsed"]);
    const booking = (id: string, date: string) =>
      ({
        id,
        bookingType: "customer",
        status: "completed",
        date,
        time: "10:00",
        stylistId: "s1",
        serviceId: "cut",
        servicePrice: 250,
        customerName: "Jo",
        customerEmail: "",
        createdAt: "2026-01-01T00:00:00Z",
      }) as never;
    const bookings = ["2026-07-10", "2026-08-10", "2026-09-10", "2026-10-10", "2026-11-01"].map((d, i) => booking(`b${i}`, d));
    const client = buildClient("0412345678", bookings, { tags: [], blocked: false }, TODAY, "2026-11-07T00:00:00Z");
    expect(client.categories).toEqual(["loyal", "highSpender"]);
    expect(client.firstVisitAt).toBe("2026-07-10");
    expect(client.lastVisitAt).toBe("2026-11-01");
    const card = clientCardOf(client, "0412345678");
    expect(card.categories).toEqual(["loyal"]);
    expect(JSON.stringify(card)).not.toContain("highSpender");
    expect(JSON.stringify(card)).not.toContain("totalSpend");
  });
});

describe("one mobile number, one client id, however it is typed", () => {
  const forms = ["0412 345 678", "+61 412 345 678", "61412345678", "0412-345-678", "(04) 1234 5678"];
  it("the client id and the staff search agree on every format", () => {
    for (const f of forms) {
      expect(normaliseMobile(f), f).toBe("0412345678");
      expect(phoneQueryDigits(f, 4), f).toBe("0412345678");
    }
  });
  it("the public form still accepts only the 04 form (staff forms normalise first)", () => {
    expect(validatePhone("0412 345 678")).toBe(true);
    expect(validatePhone("+61 412 345 678")).toBe(false);
    expect(validatePhone(normaliseMobile("+61 412 345 678") ?? "")).toBe(true);
  });
  it("a search from 4 digits works in either format, and is not a phone under 4", () => {
    expect(phoneQueryDigits("0412", 4)).toBe("0412");
    expect(phoneQueryDigits("+614", 4)).toBe("");
    expect(phoneQueryDigits("+6141", 4)).toBe("041");
    expect(phoneQueryDigits("041", 4)).toBe("");
    expect(phoneQueryDigits("zoe", 4)).toBe("");
  });
});
