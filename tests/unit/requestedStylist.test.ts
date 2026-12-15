import { describe, expect, it } from "vitest";
import { needsHeartConfirmation } from "../../src/lib/requestedStylist";
import { matchesFilter } from "../../src/lib/clients";

const heart = { requestedStylist: true, stylistId: "steve", date: "2026-12-03", time: "10:00 AM" };

describe("the heart: moving a booking the client asked a stylist for", () => {
  it("needs a check for any change of stylist, date or time", () => {
    expect(needsHeartConfirmation(heart, { stylistId: "yuto", date: "2026-12-03", time: "10:00 AM" })).toBe(true);
    expect(needsHeartConfirmation(heart, { stylistId: "steve", date: "2026-12-04", time: "10:00 AM" })).toBe(true);
    expect(needsHeartConfirmation(heart, { stylistId: "steve", date: "2026-12-03", time: "11:00 AM" })).toBe(true);
  });
  it("needs nothing when nothing changes, or when there is no heart", () => {
    expect(needsHeartConfirmation(heart, { stylistId: "steve", date: "2026-12-03", time: "10:00 AM" })).toBe(false);
    expect(needsHeartConfirmation({ ...heart, requestedStylist: undefined }, { stylistId: "yuto", date: "2026-12-04", time: "9:00 AM" })).toBe(false);
    expect(needsHeartConfirmation({ ...heart, requestedStylist: false }, { stylistId: "yuto", date: "2026-12-04", time: "9:00 AM" })).toBe(false);
  });
});

describe("the badge filters", () => {
  const base = { lastVisit: "2026-10-01", createdAt: "2025-01-01T00:00:00Z", blocked: false, hasUpcoming: false, hasNoShows: false, totalVisits: 3 };
  it("match the stored badges", () => {
    const c = { ...base, categories: ["loyal" as const, "highSpender" as const] };
    expect(matchesFilter(c, "badge-loyal", "2026-11-07")).toBe(true);
    expect(matchesFilter(c, "badge-highSpender", "2026-11-07")).toBe(true);
    expect(matchesFilter(c, "badge-lapsed", "2026-11-07")).toBe(false);
    expect(matchesFilter(base, "badge-loyal", "2026-11-07")).toBe(false); // an old record with no badges
  });
  it("leave the older 90-day Lapsed filter alone (win-back uses it)", () => {
    expect(matchesFilter({ ...base, lastVisit: "2026-07-01" }, "lapsed", "2026-11-07")).toBe(true);
    expect(matchesFilter({ ...base, lastVisit: "2026-10-01" }, "lapsed", "2026-11-07")).toBe(false);
  });
});
