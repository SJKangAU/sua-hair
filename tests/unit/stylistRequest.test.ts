import { describe, expect, it } from "vitest";
import { reassignWarning, stylistRequestLabel, stylistRequestOf } from "../../src/lib/stylistRequest";

const cust = { bookingType: "customer" as const, stylistId: "s1", stylistName: "Steve" };

describe("stylistRequest", () => {
  it("a customer booking without the automatic flag is a named request", () => {
    expect(stylistRequestOf(cust)).toBe("requested");
    expect(stylistRequestLabel(cust)).toBe("Requested Steve");
  });
  it("assignedAutomatically or a legacy 'any' means no preference", () => {
    expect(stylistRequestOf({ ...cust, assignedAutomatically: true })).toBe("any");
    expect(stylistRequestOf({ ...cust, stylistId: "any" })).toBe("any");
    expect(stylistRequestLabel({ ...cust, assignedAutomatically: true })).toBe("Any stylist");
  });
  it("walk-ins, breaks and training carry no request", () => {
    for (const bookingType of ["walkin", "break", "training"] as const) {
      expect(stylistRequestOf({ ...cust, bookingType })).toBeNull();
    }
  });
  it("warns only when a requested booking changes stylist", () => {
    expect(reassignWarning(cust, "s2", "Elly")).toContain("Steve");
    expect(reassignWarning(cust, "s1", "Steve")).toBeNull();
    expect(reassignWarning({ ...cust, assignedAutomatically: true }, "s2", "Elly")).toBeNull();
    expect(reassignWarning({ ...cust, bookingType: "walkin" }, "s2", "Elly")).toBeNull();
  });
});
