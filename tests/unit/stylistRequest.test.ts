import { describe, expect, it } from "vitest";
import { reassignWarning, requestedStylistIdOf, stylistRequestLabel, stylistRequestOf } from "../../src/lib/stylistRequest";

const cust = { bookingType: "customer" as const, stylistId: "s1", stylistName: "Steve" };
const names: Record<string, string> = { s1: "Steve", s2: "Elly" };
const nameOf = (id: string) => names[id];

describe("stylistRequest", () => {
  it("a customer booking without the automatic flag is a named request", () => {
    expect(stylistRequestOf(cust)).toBe("requested");
    expect(requestedStylistIdOf(cust)).toBe("s1"); // older booking: the stylist it sits with
    expect(stylistRequestLabel(cust, nameOf)).toBe("Requested Steve");
  });
  it("assignedAutomatically or a legacy 'any' means no preference", () => {
    expect(stylistRequestOf({ ...cust, assignedAutomatically: true })).toBe("any");
    expect(stylistRequestOf({ ...cust, stylistId: "any" })).toBe("any");
    expect(stylistRequestLabel({ ...cust, assignedAutomatically: true })).toBe("Any stylist");
    expect(requestedStylistIdOf({ ...cust, assignedAutomatically: true })).toBeNull();
  });
  it("walk-ins, breaks and training carry no request", () => {
    for (const bookingType of ["walkin", "break", "training"] as const) {
      expect(stylistRequestOf({ ...cust, bookingType })).toBeNull();
    }
  });
  it("after a move it still names who was asked for", () => {
    const moved = { ...cust, stylistId: "s2", stylistName: "Elly", requestedStylistId: "s1" };
    expect(stylistRequestLabel(moved, nameOf)).toBe("Requested Steve (now with Elly)");
    expect(reassignWarning(moved, "s2", "Elly", nameOf)).toContain("Steve"); // staying with Elly still warns
    expect(reassignWarning(moved, "s1", "Steve", nameOf)).toBeNull(); // moving back to who was asked: fine
  });
  it("warns only when a requested booking goes to a different stylist", () => {
    expect(reassignWarning(cust, "s2", "Elly", nameOf)).toContain("Steve");
    expect(reassignWarning(cust, "s1", "Steve", nameOf)).toBeNull();
    expect(reassignWarning({ ...cust, assignedAutomatically: true }, "s2", "Elly")).toBeNull();
    expect(reassignWarning({ ...cust, bookingType: "walkin" }, "s2", "Elly")).toBeNull();
  });
});
