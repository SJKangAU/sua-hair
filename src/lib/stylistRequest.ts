// stylistRequest.ts
// Did the customer ask for this stylist, or leave it to the salon? The booking function sets
// `assignedAutomatically` only when the customer chose "Any Available Stylist"; a booking made
// before that (stylistId "any") is also "any". A customer booking without the flag asked for
// the named stylist, so staff should keep it with them. Walk-ins, breaks and training are
// staff-made: no request either way. Pure.

import type { Booking } from "../types";

export type StylistRequest = "requested" | "any" | null;

type Probe = Pick<Booking, "bookingType" | "stylistId" | "assignedAutomatically">;

export const stylistRequestOf = (b: Probe): StylistRequest => {
  if (b.bookingType !== "customer") return null;
  return b.assignedAutomatically === true || b.stylistId === "any" ? "any" : "requested";
};

/** Short badge text for a booking card / timeline block / drawer. */
export const stylistRequestLabel = (b: Probe & { stylistName?: string }): string | null => {
  const kind = stylistRequestOf(b);
  if (kind === "requested") return `Requested ${b.stylistName ?? "this stylist"}`;
  if (kind === "any") return "Any stylist";
  return null;
};

/**
 * The warning to confirm before moving a booking to a different stylist, or null when none is
 * needed (not a stylist-specific request, or the stylist is not changing). The owner or stylist
 * may still go ahead.
 */
export const reassignWarning = (b: Probe & { stylistName?: string }, toStylistId: string, toName: string): string | null => {
  if (stylistRequestOf(b) !== "requested" || b.stylistId === toStylistId) return null;
  return `The client asked for ${b.stylistName ?? "their stylist"} specifically. Move this booking to ${toName} anyway?`;
};
