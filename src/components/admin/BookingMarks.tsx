// BookingMarks.tsx
// The marks on a booking wherever it is listed (timeline block, Today agenda, bookings list):
// the heart when the client asked for this stylist, and the alert badge when the client has an
// alert (DEC-070, DEC-071). Reads the shared alert directory, so it costs no query of its own.

import { useAlertsFor } from "../../context/AlertDirectoryContext";
import { clientIdOfBookingRow } from "../../hooks/useClientAlerts";
import { AlertBadge, RequestedHeart } from "./ClientBadges";
import type { Booking } from "../../types";

interface Props {
  booking: Pick<Booking, "bookingType" | "clientId" | "customerPhone" | "requestedStylist">;
  compact?: boolean;
}

const BookingMarks = ({ booking, compact = false }: Props) => {
  const alerts = useAlertsFor(clientIdOfBookingRow(booking));
  if (!booking.requestedStylist && alerts.length === 0) return null;
  return (
    <span style={{ display: "inline-flex", gap: 4, alignItems: "center", marginLeft: 6, verticalAlign: "middle" }}>
      {booking.requestedStylist && <RequestedHeart size={compact ? 12 : 14} />}
      {alerts.length > 0 && <AlertBadge count={alerts.length} compact={compact} />}
    </span>
  );
};

export default BookingMarks;
