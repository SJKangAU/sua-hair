// requestedStylist.ts
// The heart (DEC-085): a client who asked for a particular stylist by name. Such a booking
// should not be shuffled to another stylist or time without asking them. Staff can still move
// it (things happen), but only deliberately: dragging is refused, and the reschedule form asks
// them to confirm they have checked with the client. Pure, so it can be tested.

import type { Booking } from "../types";

export const HEART_DRAG_MESSAGE =
  "This client asked for this stylist, so it can't be dragged. Open the booking and use Reschedule after checking with them.";

export const HEART_MOVE_NOTICE =
  "This client asked for this stylist by name. Please check with them before changing the stylist, date or time.";

/** Is moving this booking something that needs the extra check? */
export const needsHeartConfirmation = (
  booking: Pick<Booking, "requestedStylist" | "stylistId" | "date" | "time">,
  target: { stylistId: string; date: string; time: string },
): boolean =>
  booking.requestedStylist === true &&
  (booking.stylistId !== target.stylistId || booking.date !== target.date || booking.time !== target.time);
