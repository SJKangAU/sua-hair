// The booking reader keeps only the fields it lists: a new one must be added there or the
// screens never see it.
import { describe, expect, it } from "vitest";
import { bookingConverter } from "../../src/lib/converters";

describe("bookingConverter", () => {
  it("keeps the call status, which the approve button needs", () => {
    const snapshot = { id: "b1", data: () => ({ callStatus: "needed" }) };
    const booking = bookingConverter.fromFirestore(snapshot as never);
    expect(booking.callStatus).toBe("needed");
  });
});
