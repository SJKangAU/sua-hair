// useClientAlerts.ts
// The alert notes of a client (DEC-084), read from the client's card (clientCards/{id}), which
// both the owner and the booked stylist may read. A client the signed-in person may not open
// simply has no alerts here: the read is denied and treated as none.
//
//   useClientAlerts(id)   live, for one client (the booking form, the booking drawer)
//   (a whole day of bookings uses AlertDirectoryContext instead: one query, not one per booking)

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../lib/firebase";
import { clientIdFromPhone } from "../lib/clients";
import type { Booking, ClientAlert } from "../types";

const NONE: ClientAlert[] = [];

const alertsOf = (data: { alerts?: unknown } | undefined): ClientAlert[] =>
  Array.isArray(data?.alerts)
    ? (data!.alerts as ClientAlert[]).filter((a) => a && typeof a.text === "string" && a.text)
    : NONE;

/** The client a booking belongs to: its stored id, else the phone's id, else none. */
export const clientIdOfBookingRow = (b: Pick<Booking, "bookingType" | "clientId" | "customerPhone">): string | null => {
  if (b.bookingType !== "customer" && b.bookingType !== "walkin") return null;
  return b.clientId || clientIdFromPhone(b.customerPhone);
};

export const useClientAlerts = (clientId: string | null | undefined): ClientAlert[] => {
  const [state, setState] = useState<{ id: string; alerts: ClientAlert[] } | null>(null);
  useEffect(() => {
    if (!clientId) return;
    return onSnapshot(
      doc(db, "clientCards", clientId),
      (snap) => setState({ id: clientId, alerts: alertsOf(snap.data()) }),
      () => setState({ id: clientId, alerts: NONE }),
    );
  }, [clientId]);
  return clientId && state?.id === clientId ? state.alerts : NONE;
};
