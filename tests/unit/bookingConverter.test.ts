import { describe, expect, it } from "vitest";
import { bookingConverter } from "../../src/lib/converters";

const snap = (data: Record<string, unknown>) =>
  ({ id: "b1", data: () => data }) as unknown as Parameters<typeof bookingConverter.fromFirestore>[0];

describe("bookingConverter carries the heart and the staff note (a field the converter drops never reaches the screen)", () => {
  it("keeps requestedStylist and the signed staff note", () => {
    const b = bookingConverter.fromFirestore(
      snap({ requestedStylist: true, staffNote: "Quiet chair", staffNoteBy: "Steve", staffNoteByUid: "u1", staffNoteAt: "2026-12-01T00:00:00Z" }),
    );
    expect(b).toMatchObject({ requestedStylist: true, staffNote: "Quiet chair", staffNoteBy: "Steve", staffNoteByUid: "u1", staffNoteAt: "2026-12-01T00:00:00Z" });
  });
  it("leaves them unset on an ordinary booking", () => {
    const b = bookingConverter.fromFirestore(snap({ customerName: "Jo" }));
    expect(b.requestedStylist).toBeUndefined();
    expect(b.staffNote).toBeUndefined();
  });
});
