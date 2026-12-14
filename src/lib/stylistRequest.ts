// stylistRequest.ts
// Did the customer ask for a stylist, or leave it to the salon? The booking function stores
// `requestedStylistId` when the customer named one, and `assignedAutomatically` when they chose
// "Any Available Stylist" (older bookings may also carry stylistId "any"). A customer booking
// with neither is older than `requestedStylistId`: the stylist it sits with was the one asked
// for, until staff move it (useBookings then records the original). Walk-ins, breaks and
// training are staff-made: no request either way. Pure.

import type { Booking } from "../types";

export type StylistRequest = "requested" | "any" | null;

type Probe = Pick<Booking, "bookingType" | "stylistId" | "assignedAutomatically" | "requestedStylistId"> & {
  stylistName?: string;
};

export const stylistRequestOf = (b: Probe): StylistRequest => {
  if (b.bookingType !== "customer") return null;
  return b.assignedAutomatically === true || b.stylistId === "any" ? "any" : "requested";
};

/** The stylist the customer asked for (only when stylistRequestOf is "requested"). */
export const requestedStylistIdOf = (b: Probe): string | null =>
  stylistRequestOf(b) === "requested" ? b.requestedStylistId ?? b.stylistId : null;

/**
 * Short badge text for a booking card / drawer. `nameOf` turns a stylist id into a name (the
 * salon's stylists); when the booking now sits with someone else it says so.
 */
export const stylistRequestLabel = (b: Probe, nameOf?: (id: string) => string | undefined): string | null => {
  const kind = stylistRequestOf(b);
  if (kind === "any") return "Any stylist";
  if (kind !== "requested") return null;
  const askedId = requestedStylistIdOf(b) as string;
  const asked = askedId === b.stylistId ? b.stylistName : nameOf?.(askedId) ?? "their stylist";
  return askedId === b.stylistId ? `Requested ${asked ?? "this stylist"}` : `Requested ${asked} (now with ${b.stylistName ?? "someone else"})`;
};

/**
 * The warning to confirm before moving a booking to a stylist other than the one the client
 * asked for, or null when none is needed. Staff may still go ahead.
 */
export const reassignWarning = (
  b: Probe,
  toStylistId: string,
  toName: string,
  nameOf?: (id: string) => string | undefined,
): string | null => {
  const askedId = requestedStylistIdOf(b);
  if (!askedId || askedId === toStylistId) return null;
  const asked = askedId === b.stylistId ? b.stylistName : nameOf?.(askedId);
  return `The client asked for ${asked ?? "a particular stylist"} specifically. Move this booking to ${toName} anyway?`;
};
